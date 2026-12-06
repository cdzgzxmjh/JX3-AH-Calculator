package com.jx3.historytool;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.concurrent.Executors;

/** 只读 HTTP API + 静态历史/走势文件。 */
public class ApiServer {
    private final Config cfg;
    private final HistoryStore store;
    private final Collector collector;
    private final Path root;
    private HttpServer server;

    public ApiServer(Config cfg, HistoryStore store, Collector collector) {
        this.cfg = cfg;
        this.store = store;
        this.collector = collector;
        this.root = Paths.get(cfg.dataDir).toAbsolutePath().normalize();
    }

    public void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress(cfg.bind, cfg.port), 0);
        server.createContext("/", this::handle);
        server.setExecutor(Executors.newFixedThreadPool(8));
        server.start();
        System.out.println("[api] listening on http://" + cfg.bind + ":" + cfg.port + "/");
        System.out.println("[api] data dir: " + root);
    }

    public void stop() {
        if (server != null) server.stop(1);
    }

    private void handle(HttpExchange ex) throws IOException {
        try {
            cors(ex);
            if ("OPTIONS".equalsIgnoreCase(ex.getRequestMethod())) {
                ex.sendResponseHeaders(204, -1);
                return;
            }
            String path = ex.getRequestURI().getPath();
            if ("/api/health".equals(path)) {
                ObjectNode n = Json.obj();
                n.put("ok", collector.lastError() == null);
                n.put("now", Json.now());
                n.put("busy", collector.busy());
                n.put("lastCollectedAt", collector.lastCollectedAt() == null ? "" : collector.lastCollectedAt());
                n.put("lastValid", collector.lastValid());
                n.put("lastError", collector.lastError() == null ? "" : collector.lastError());
                n.put("dataDir", root.toString());
                sendJson(ex, 200, Json.pretty(n));
                return;
            }
            if ("/api/config".equals(path)) {
                ObjectNode n = (ObjectNode) Json.MAPPER.valueToTree(cfg);
                n.put("adminToken", cfg.adminToken == null || cfg.adminToken.isEmpty() ? "" : "***");
                n.put("servers", cfg.servers.size());
                n.put("items", cfg.items.size());
                n.put("stones", cfg.stones.size());
                sendJson(ex, 200, Json.pretty(n));
                return;
            }
            if ("/api/collect".equals(path)) {
                if (!"POST".equalsIgnoreCase(ex.getRequestMethod())) {
                    sendJson(ex, 405, "{\"error\":\"POST required\"}");
                    return;
                }
                if (cfg.adminToken != null && !cfg.adminToken.isEmpty()) {
                    String token = ex.getRequestHeaders().getFirst("X-Admin-Token");
                    if (!cfg.adminToken.equals(token)) {
                        sendJson(ex, 403, "{\"error\":\"forbidden\"}");
                        return;
                    }
                }
                if (collector.busy()) {
                    sendJson(ex, 202, "{\"ok\":true,\"status\":\"already-running\"}");
                    return;
                }
                Thread t = new Thread(collector::collectSafe, "manual-collect");
                t.setDaemon(true);
                t.start();
                sendJson(ex, 202, "{\"ok\":true,\"status\":\"started\"}");
                return;
            }
            String rel = null;
            if (path.startsWith("/price-history/")) rel = "price-history/" + path.substring("/price-history/".length());
            else if (path.startsWith("/price-trends/")) rel = "price-trends/" + path.substring("/price-trends/".length());
            else if (path.startsWith("/api/history/")) rel = "price-history/" + path.substring("/api/history/".length());
            else if (path.startsWith("/api/trends/")) rel = "price-trends/" + path.substring("/api/trends/".length());
            else if ("/".equals(path)) {
                ObjectNode n = Json.obj();
                n.put("name", "jx3-history-tool");
                n.put("version", "1.0.0");
                n.put("health", "/api/health");
                n.put("history", "/price-history/");
                n.put("trends", "/price-trends/");
                sendJson(ex, 200, Json.pretty(n));
                return;
            }
            if (rel == null) {
                sendJson(ex, 404, "{\"error\":\"not found\"}");
                return;
            }
            serveFile(ex, rel);
        } catch (Exception e) {
            e.printStackTrace(System.err);
            try { sendJson(ex, 500, "{\"error\":\"internal error\"}"); } catch (Exception ignored) {}
        } finally {
            ex.close();
        }
    }

    private void serveFile(HttpExchange ex, String rel) throws IOException {
        String decoded = URLDecoder.decode(rel, StandardCharsets.UTF_8);
        Path file = root.resolve(decoded).normalize();
        if (!file.startsWith(root) || !Files.isRegularFile(file)) {
            sendJson(ex, 404, "{\"error\":\"file not found\"}");
            return;
        }
        byte[] bytes = Files.readAllBytes(file);
        String name = file.getFileName().toString();
        String type = name.endsWith(".json") ? "application/json; charset=utf-8" : "application/octet-stream";
        ex.getResponseHeaders().set("Content-Type", type);
        ex.getResponseHeaders().set("Cache-Control", "no-cache");
        if ("HEAD".equalsIgnoreCase(ex.getRequestMethod())) {
            ex.sendResponseHeaders(200, -1);
            return;
        }
        ex.sendResponseHeaders(200, bytes.length);
        try (OutputStream os = ex.getResponseBody()) { os.write(bytes); }
    }

    private void sendJson(HttpExchange ex, int status, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
        ex.getResponseHeaders().set("Cache-Control", "no-cache");
        ex.sendResponseHeaders(status, bytes.length);
        try (OutputStream os = ex.getResponseBody()) { os.write(bytes); }
    }

    private static void cors(HttpExchange ex) {
        ex.getResponseHeaders().set("Access-Control-Allow-Origin", "*");
        ex.getResponseHeaders().set("Access-Control-Allow-Methods", "GET, HEAD, POST, OPTIONS");
        ex.getResponseHeaders().set("Access-Control-Allow-Headers", "Content-Type, X-Admin-Token");
        ex.getResponseHeaders().set("Access-Control-Max-Age", "600");
    }
}

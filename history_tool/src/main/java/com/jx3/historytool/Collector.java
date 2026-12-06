package com.jx3.historytool;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;

/** 从 JX3BOX 拍卖接口采集 17 个区服的报价，过滤后交给 HistoryStore。 */
public class Collector {
    private final Config cfg;
    private final HistoryStore store;
    private final HttpClient http;
    private final AtomicBoolean running = new AtomicBoolean(false);
    private volatile String lastError;
    private volatile String lastCollectedAt;
    private volatile int lastValid;

    public Collector(Config cfg, HistoryStore store) {
        this.cfg = cfg;
        this.store = store;
        this.http = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .followRedirects(HttpClient.Redirect.NORMAL)
                .build();
    }

    public String lastError() { return lastError; }
    public String lastCollectedAt() { return lastCollectedAt; }
    public int lastValid() { return lastValid; }
    public boolean busy() { return running.get(); }

    public void collectSafe() {
        if (!running.compareAndSet(false, true)) {
            System.out.println("[collect] previous run still active, skip");
            return;
        }
        long start = System.currentTimeMillis();
        try {
            collect();
            lastError = null;
            System.out.println("[collect] done in " + (System.currentTimeMillis() - start) + "ms, valid=" + lastValid);
        } catch (Throwable e) {
            lastError = e.getClass().getSimpleName() + ": " + e.getMessage();
            System.err.println("[collect] failed: " + lastError);
            e.printStackTrace(System.err);
        } finally {
            running.set(false);
        }
    }

    private void collect() throws Exception {
        List<String> itemKeys = new ArrayList<>();
        Map<String, Config.Item> itemByKey = new LinkedHashMap<>();
        for (Config.Item item : cfg.items) {
            if (item.gameKey != null && !item.gameKey.isEmpty()) {
                itemKeys.add(item.gameKey);
                itemByKey.put(item.gameKey, item);
            }
        }
        List<String> stoneKeys = new ArrayList<>();
        Map<String, Config.Stone> stoneByKey = new LinkedHashMap<>();
        for (Config.Stone stone : cfg.stones) {
            if (stone.itemId != null && !stone.itemId.isEmpty()) {
                stoneKeys.add(stone.itemId);
                stoneByKey.put(stone.itemId, stone);
            }
        }
        List<String> allKeys = new ArrayList<>(itemKeys);
        allKeys.addAll(stoneKeys);

        Map<String, Map<String, Double>> prices = new LinkedHashMap<>();
        Map<String, Map<String, Double>> stones = new LinkedHashMap<>();
        Map<String, int[]> coverage = new LinkedHashMap<>();
        Map<String, Double> primaryItems = new LinkedHashMap<>();
        Map<String, Double> catalog = store.catalogItems();
        Map<String, Double> stoneCatalog = store.catalogStones();
        int validTotal = 0;

        for (Config.Server server : cfg.servers) {
            Map<String, Double> srvPrices = new LinkedHashMap<>();
            Map<String, Double> srvStones = new LinkedHashMap<>();
            int valid = 0, filtered = 0, noQuote = 0;
            Map<String, JsonNode> found = new LinkedHashMap<>();
            for (int i = 0; i < allKeys.size(); i += Math.max(1, cfg.batchSize)) {
                List<String> batch = allKeys.subList(i, Math.min(allKeys.size(), i + Math.max(1, cfg.batchSize)));
                try {
                    JsonNode arr = fetchBatch(server.name, batch);
                    if (arr != null && arr.isArray()) {
                        for (JsonNode q : arr) {
                            String key = q.path("item_id").asText("");
                            if (!key.isEmpty()) found.put(key, q);
                        }
                    }
                } catch (Exception e) {
                    System.err.println("[warn] " + server.name + " batch " + i + " failed: " + e.getMessage());
                }
            }
            for (String key : itemKeys) {
                Config.Item item = itemByKey.get(key);
                JsonNode q = found.get(key);
                Double gold = quoteGold(q);
                if (gold == null) {
                    if (q != null) filtered++; else noQuote++;
                    continue;
                }
                if (!(gold > 0) || gold > cfg.maxItemGold) { filtered++; continue; }
                if (sampleOf(q) < cfg.minSample) { filtered++; continue; }
                double old = catalog.getOrDefault(item.id, 0.0);
                if (old > 0 && gold > old * cfg.maxRatio) { filtered++; continue; }
                if (old <= 0 && gold > 1000) { filtered++; continue; }
                srvPrices.put(item.id, Json.round2(gold));
                valid++;
                if (server.id.equals(cfg.primaryServerId)) {
                    primaryItems.put(item.id, Json.round2(gold));
                    catalog.put(item.id, Json.round2(gold));
                }
            }
            for (String key : stoneKeys) {
                Config.Stone stone = stoneByKey.get(key);
                JsonNode q = found.get(key);
                Double gold = quoteGold(q);
                if (gold == null) {
                    if (q != null) filtered++; else noQuote++;
                    continue;
                }
                if (!(gold > 0) || gold > cfg.maxStoneGold) { filtered++; continue; }
                if (sampleOf(q) < 1) { filtered++; continue; }
                double old = stoneCatalog.getOrDefault(String.valueOf(stone.level), 0.0);
                if (old > 0 && gold > old * cfg.maxRatio) { filtered++; continue; }
                srvStones.put(String.valueOf(stone.level), Json.round2(gold));
                valid++;
            }
            prices.put(server.id, srvPrices);
            stones.put(server.id, srvStones);
            coverage.put(server.id, new int[]{valid, filtered, noQuote});
            validTotal += valid;
            System.out.println("[collect] " + server.name + " valid=" + valid + " filtered=" + filtered + " noQuote=" + noQuote);
        }

        if (validTotal == 0) {
            throw new IllegalStateException("no valid quotes from any server; skip snapshot");
        }
        if (!primaryItems.isEmpty()) {
            store.updateCatalog(primaryItems, null);
        }
        lastCollectedAt = Json.now();
        lastValid = validTotal;
        String file = store.recordSnapshot(lastCollectedAt, prices, stones, coverage);
        if (file == null) System.out.println("[collect] price unchanged; skip snapshot");
    }

    private JsonNode fetchBatch(String serverName, List<String> keys) throws Exception {
        ObjectNode body = Json.obj();
        body.put("aggregate_type", "hourly");
        ArrayNode arr = Json.MAPPER.createArrayNode();
        for (String key : keys) arr.add(key);
        body.set("item_ids", arr);
        body.put("server", serverName);
        String payload = Json.write(body);
        Exception last = null;
        for (int attempt = 1; attempt <= 3; attempt++) {
            try {
                HttpRequest req = HttpRequest.newBuilder(URI.create(cfg.auctionUrl))
                        .timeout(Duration.ofSeconds(Math.max(5, cfg.collectTimeoutSeconds)))
                        .header("Content-Type", "application/json")
                        .header("User-Agent", cfg.userAgent)
                        .POST(HttpRequest.BodyPublishers.ofString(payload))
                        .build();
                HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
                if (res.statusCode() >= 200 && res.statusCode() < 300) {
                    return Json.read(res.body());
                }
                throw new IllegalStateException("HTTP " + res.statusCode() + " " + abbreviate(res.body()));
            } catch (Exception e) {
                last = e;
                if (attempt < 3) Thread.sleep(400L * attempt);
            }
        }
        throw last == null ? new IllegalStateException("unknown fetch error") : last;
    }

    private static Double quoteGold(JsonNode q) {
        if (q == null) return null;
        JsonNode p = q.path("price");
        if (!p.isNumber()) return null;
        double copper = p.asDouble();
        if (copper <= 0) return null;
        return copper / 10000.0;
    }

    private static int sampleOf(JsonNode q) {
        if (q == null) return 0;
        JsonNode s = q.path("sample");
        if (s.isNumber()) return s.asInt();
        try { return Integer.parseInt(s.asText("0")); } catch (Exception e) { return 0; }
    }

    private static String abbreviate(String s) {
        if (s == null) return "";
        return s.length() <= 200 ? s : s.substring(0, 200) + "...";
    }
}

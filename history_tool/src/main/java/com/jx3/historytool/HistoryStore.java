package com.jx3.historytool;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * 本地历史存储 + 原始历史/走势文档生成。
 *
 * 数据目录：
 *   snapshots/YYYY-MM-DD/*.json      每次采集的完整快照（内部格式）
 *   price-history/index.json         日期索引
 *   price-history/days/*.json        原始历史（base + samples 增量）
 *   price-trends/index.json          最近 queryDays 的走势 manifest
 *   price-trends/days/*.json         当天的区服趋势
 *   price-trends/servers/<id>/*.json 单区服走势
 *   price-trends/meta/*.json         每个日期的文件元数据/哈希
 */
public class HistoryStore {
    private static final DateTimeFormatter DAY = DateTimeFormatter.ISO_LOCAL_DATE;
    private final Config cfg;
    private final Path root;
    private final Path snapshots;
    private final Path historyDir;
    private final Path trendsDir;
    private final Map<String, Double> catalog = new LinkedHashMap<>();
    private final Map<String, Double> stoneCatalog = new LinkedHashMap<>();

    public HistoryStore(Config cfg) {
        this.cfg = cfg;
        this.root = Paths.get(cfg.dataDir).toAbsolutePath().normalize();
        this.snapshots = root.resolve("snapshots");
        this.historyDir = root.resolve("price-history");
        this.trendsDir = root.resolve("price-trends");
        try {
            Files.createDirectories(snapshots);
            Files.createDirectories(historyDir.resolve("days"));
            Files.createDirectories(trendsDir.resolve("days"));
            Files.createDirectories(trendsDir.resolve("servers"));
            Files.createDirectories(trendsDir.resolve("meta"));
        } catch (IOException e) {
            throw new IllegalStateException("cannot create data dirs", e);
        }
        loadCatalog();
    }

    private int itemCount() {
        return cfg.itemCount > 0 ? cfg.itemCount : cfg.items.size();
    }

    private void loadCatalog() {
        Path file = root.resolve("catalog.json");
        if (Files.isRegularFile(file)) {
            JsonNode node = Json.read(file);
            JsonNode items = node.path("items");
            if (items.isObject()) items.fields().forEachRemaining(e -> {
                if (e.getValue().isNumber()) catalog.put(e.getKey(), e.getValue().asDouble());
            });
            JsonNode stones = node.path("stones");
            if (stones.isObject()) stones.fields().forEachRemaining(e -> {
                if (e.getValue().isNumber()) stoneCatalog.put(e.getKey(), e.getValue().asDouble());
            });
        }
        for (Config.Item item : cfg.items) {
            if (item.id != null && item.base > 0) catalog.putIfAbsent(item.id, Json.round2(item.base));
        }
        for (Config.Stone stone : cfg.stones) {
            if (stone.level > 0 && stone.base > 0) stoneCatalog.putIfAbsent(String.valueOf(stone.level), Json.round2(stone.base));
        }
    }

    public synchronized void updateCatalog(Map<String, Double> itemPrices, Map<String, Double> stonePrices) {
        if (itemPrices != null) itemPrices.forEach((k, v) -> { if (v != null && v > 0) catalog.put(k, Json.round2(v)); });
        if (stonePrices != null) stonePrices.forEach((k, v) -> { if (v != null && v > 0) stoneCatalog.put(k, Json.round2(v)); });
        ObjectNode node = Json.obj();
        node.set("items", Json.MAPPER.valueToTree(catalog));
        node.set("stones", Json.MAPPER.valueToTree(stoneCatalog));
        node.put("updatedAt", Json.now());
        Json.writeAtomic(root.resolve("catalog.json"), Json.pretty(node));
    }

    public synchronized Map<String, Double> catalogItems() { return new LinkedHashMap<>(catalog); }
    public synchronized Map<String, Double> catalogStones() { return new LinkedHashMap<>(stoneCatalog); }

    public synchronized String recordSnapshot(String at,
                                              Map<String, Map<String, Double>> prices,
                                              Map<String, Map<String, Double>> stones,
                                              Map<String, int[]> coverage) {
        String date = Json.dateOf(at);
        List<JsonNode> existing = loadSnapshots(date);
        if (!existing.isEmpty()) {
            JsonNode last = existing.get(existing.size() - 1);
            if (nested(last.path("prices")).equals(prices)
                    && nested(last.path("stones")).equals(stones)
                    && flat(last.path("catalogPrices")).equals(catalog)
                    && flat(last.path("stoneCatalogPrices")).equals(stoneCatalog)) {
                return null;
            }
        }
        ObjectNode snap = Json.obj();
        snap.put("schemaVersion", 1);
        snap.put("at", at);
        snap.put("catalogVersion", cfg.catalogVersion);
        snap.put("itemCount", itemCount());
        snap.put("source", "update");
        snap.set("requested", Json.MAPPER.valueToTree(cfg.servers.stream().map(s -> s.id).collect(Collectors.toList())));
        snap.set("coverage", Json.MAPPER.valueToTree(coverage));
        snap.set("prices", Json.MAPPER.valueToTree(prices));
        snap.set("stones", Json.MAPPER.valueToTree(stones));
        snap.set("catalogPrices", Json.MAPPER.valueToTree(catalog));
        snap.set("stoneCatalogPrices", Json.MAPPER.valueToTree(stoneCatalog));
        Path file = snapshots.resolve(date).resolve(Json.safeName(at) + ".json");
        Json.writeAtomic(file, Json.write(snap));
        rebuildDay(date);
        rebuildHistoryIndex();
        updateManifest();
        cleanup();
        return file.toString();
    }

    public synchronized void rebuildRecent() {
        for (String date : snapshotDates()) {
            boolean missing = !Files.isRegularFile(historyDir.resolve("days").resolve(date + ".json"))
                    || !Files.isRegularFile(trendsDir.resolve("days").resolve(date + ".json"))
                    || !Files.isRegularFile(trendsDir.resolve("meta").resolve(date + ".json"));
            if (missing || date.equals(Json.today())) {
                rebuildDay(date);
            }
        }
        rebuildHistoryIndex();
        updateManifest();
        cleanup();
    }

    private List<String> snapshotDates() {
        if (!Files.isDirectory(snapshots)) return List.of();
        try (Stream<Path> s = Files.list(snapshots)) {
            return s.filter(Files::isDirectory)
                    .map(p -> p.getFileName().toString())
                    .filter(d -> d.matches("\\d{4}-\\d{2}-\\d{2}"))
                    .sorted().collect(Collectors.toList());
        } catch (IOException e) {
            return List.of();
        }
    }

    private List<JsonNode> loadSnapshots(String date) {
        Path dir = snapshots.resolve(date);
        if (!Files.isDirectory(dir)) return List.of();
        List<JsonNode> list = new ArrayList<>();
        try (Stream<Path> s = Files.list(dir)) {
            for (Path p : s.filter(f -> f.toString().endsWith(".json")).sorted().collect(Collectors.toList())) {
                try {
                    list.add(Json.read(p));
                } catch (Exception e) {
                    System.err.println("[warn] skip bad snapshot " + p + ": " + e.getMessage());
                }
            }
        } catch (IOException e) {
            return List.of();
        }
        list.sort(Comparator.comparing(n -> n.path("at").asText("")));
        return list;
    }

    private void rebuildDay(String date) {
        List<JsonNode> snaps = loadSnapshots(date);
        if (snaps.isEmpty()) return;
        JsonNode first = snaps.get(0);
        ObjectNode day = Json.obj();
        day.put("schemaVersion", 2);
        day.put("date", date);
        day.put("timezone", cfg.timezone);
        day.put("catalogVersion", first.path("catalogVersion").asText(cfg.catalogVersion));
        day.put("itemCount", first.path("itemCount").asInt(itemCount()));
        day.put("createdAt", first.path("at").asText());
        day.put("updatedAt", snaps.get(snaps.size() - 1).path("at").asText());
        ObjectNode base = Json.obj();
        base.put("at", first.path("at").asText());
        base.set("requested", first.path("requested").deepCopy());
        base.put("source", first.path("source").asText("update"));
        base.set("coverage", first.path("coverage").deepCopy());
        base.set("prices", first.path("prices").deepCopy());
        base.set("stones", first.path("stones").deepCopy());
        base.set("catalogPrices", first.path("catalogPrices").deepCopy());
        base.set("stoneCatalogPrices", first.path("stoneCatalogPrices").deepCopy());
        day.set("base", base);

        ArrayNode samples = Json.MAPPER.createArrayNode();
        Map<String, Map<String, Double>> prevPrices = nested(first.path("prices"));
        Map<String, Map<String, Double>> prevStones = nested(first.path("stones"));
        Map<String, Double> prevCatalog = flat(first.path("catalogPrices"));
        Map<String, Double> prevStoneCatalog = flat(first.path("stoneCatalogPrices"));
        for (int i = 1; i < snaps.size(); i++) {
            JsonNode s = snaps.get(i);
            Map<String, Map<String, Double>> curPrices = nested(s.path("prices"));
            Map<String, Map<String, Double>> curStones = nested(s.path("stones"));
            Map<String, Double> curCatalog = flat(s.path("catalogPrices"));
            Map<String, Double> curStoneCatalog = flat(s.path("stoneCatalogPrices"));
            Map<String, Object> pd = diffNested(prevPrices, curPrices);
            Map<String, Object> sd = diffNested(prevStones, curStones);
            Map<String, Double> cd = diffFlat(prevCatalog, curCatalog);
            Map<String, Double> scd = diffFlat(prevStoneCatalog, curStoneCatalog);
            int changed = countNested(pd) + countNested(sd) + cd.size() + scd.size();
            if (changed > 0) {
                ObjectNode sample = Json.obj();
                sample.put("at", s.path("at").asText());
                sample.set("requested", s.path("requested").deepCopy());
                sample.set("coverage", s.path("coverage").deepCopy());
                sample.put("source", s.path("source").asText("update"));
                if (!pd.isEmpty()) sample.set("prices", Json.MAPPER.valueToTree(pd));
                if (!sd.isEmpty()) sample.set("stones", Json.MAPPER.valueToTree(sd));
                if (!cd.isEmpty()) sample.set("catalogPrices", Json.MAPPER.valueToTree(cd));
                if (!scd.isEmpty()) sample.set("stoneCatalogPrices", Json.MAPPER.valueToTree(scd));
                String cv = s.path("catalogVersion").asText("");
                if (!cv.isEmpty() && !cv.equals(day.path("catalogVersion").asText())) sample.put("catalogVersion", cv);
                samples.add(sample);
            }
            prevPrices = curPrices; prevStones = curStones; prevCatalog = curCatalog; prevStoneCatalog = curStoneCatalog;
        }
        day.set("samples", samples);
        String historyText = Json.write(day);
        Json.writeAtomic(historyDir.resolve("days").resolve(date + ".json"), historyText);

        byte[] historyBytes = historyText.getBytes(StandardCharsets.UTF_8);
        int points = 1 + samples.size();
        ObjectNode meta = Json.obj();
        meta.put("date", date);
        meta.put("points", points);
        meta.put("baseAt", first.path("at").asText());
        meta.put("lastAt", day.path("updatedAt").asText());
        meta.put("hash", Json.sha256(historyText));
        meta.put("bytes", historyBytes.length);
        meta.put("dayFile", "days/" + date + ".json");
        meta.put("serverFile", "servers/{server}/" + date + ".json");

        writeTrendsForDate(date, snaps, meta);
        Json.writeAtomic(trendsDir.resolve("meta").resolve(date + ".json"), Json.write(meta));
    }

    private void writeTrendsForDate(String date, List<JsonNode> snaps, ObjectNode meta) {
        // 先算出每个快照下每个区服的有效价（quotes 覆盖 catalogPrices）。
        List<Map<String, Map<String, Double>>> effPrices = new ArrayList<>();
        List<Map<String, Map<String, Double>>> effStones = new ArrayList<>();
        List<Map<String, Map<String, Double>>> quotesByServer = new ArrayList<>();
        List<Map<String, Map<String, Double>>> stonesByServer = new ArrayList<>();
        for (JsonNode s : snaps) {
            Map<String, Map<String, Double>> catalogMap = new LinkedHashMap<>();
            Map<String, Double> cp = flat(s.path("catalogPrices"));
            Map<String, Double> scp = flat(s.path("stoneCatalogPrices"));
            Map<String, Map<String, Double>> q = nested(s.path("prices"));
            Map<String, Map<String, Double>> st = nested(s.path("stones"));
            quotesByServer.add(q);
            stonesByServer.add(st);
            Map<String, Map<String, Double>> ep = new LinkedHashMap<>();
            Map<String, Map<String, Double>> es = new LinkedHashMap<>();
            for (Config.Server server : cfg.servers) {
                Map<String, Double> merged = new LinkedHashMap<>(cp);
                Map<String, Double> qq = q.getOrDefault(server.id, Map.of());
                merged.putAll(qq);
                ep.put(server.id, merged);
                Map<String, Double> mergedStones = new LinkedHashMap<>(scp);
                mergedStones.putAll(st.getOrDefault(server.id, Map.of()));
                es.put(server.id, mergedStones);
            }
            effPrices.add(ep);
            effStones.add(es);
        }

        ObjectNode dayDoc = Json.obj();
        dayDoc.put("schemaVersion", 1);
        dayDoc.put("date", date);
        dayDoc.put("timezone", cfg.timezone);
        dayDoc.put("at", snaps.get(0).path("at").asText());
        dayDoc.put("updatedAt", snaps.get(snaps.size() - 1).path("at").asText());
        ObjectNode dayServers = Json.obj();
        long serverTotalBytes = 0;
        int serverCount = 0;
        for (Config.Server server : cfg.servers) {
            ArrayNode points = Json.MAPPER.createArrayNode();
            Map<String, Double> prevQ = null, prevSt = null;
            for (int i = 0; i < snaps.size(); i++) {
                JsonNode s = snaps.get(i);
                Map<String, Double> q = quotesByServer.get(i).getOrDefault(server.id, Map.of());
                Map<String, Double> st = stonesByServer.get(i).getOrDefault(server.id, Map.of());
                ObjectNode p = Json.obj();
                p.put("at", s.path("at").asText());
                p.put("source", s.path("source").asText("update"));
                JsonNode cov = s.path("coverage").path(server.id);
                if (!cov.isMissingNode()) p.set("coverage", cov.deepCopy());
                if (prevQ == null) {
                    p.set("quotes", Json.MAPPER.valueToTree(q));
                    p.set("stones", Json.MAPPER.valueToTree(st));
                    p.put("changed", 0);
                } else {
                    Map<String, Double> qd = diffFlat(prevQ, q);
                    Map<String, Double> sd = diffFlat(prevSt, st);
                    if (!qd.isEmpty()) p.set("quotes", Json.MAPPER.valueToTree(qd));
                    if (!sd.isEmpty()) p.set("stones", Json.MAPPER.valueToTree(sd));
                    p.put("changed", qd.size() + sd.size());
                }
                points.add(p);
                prevQ = q; prevSt = st;
            }
            dayServers.set(server.id, points);

            ObjectNode serverDoc = Json.obj();
            serverDoc.put("schemaVersion", 1);
            serverDoc.put("date", date);
            serverDoc.put("timezone", cfg.timezone);
            serverDoc.put("server", server.id);
            ArrayNode sp = Json.MAPPER.createArrayNode();
            Map<String, Double> prevP = null, prevQ2 = null, prevSt2 = null, prevSp = null;
            for (int i = 0; i < snaps.size(); i++) {
                JsonNode s = snaps.get(i);
                Map<String, Double> q = quotesByServer.get(i).getOrDefault(server.id, Map.of());
                Map<String, Double> st = stonesByServer.get(i).getOrDefault(server.id, Map.of());
                Map<String, Double> ep = effPrices.get(i).getOrDefault(server.id, Map.of());
                Map<String, Double> esp = effStones.get(i).getOrDefault(server.id, Map.of());
                ObjectNode p = Json.obj();
                p.put("at", s.path("at").asText());
                p.put("source", s.path("source").asText("update"));
                JsonNode cov = s.path("coverage").path(server.id);
                if (!cov.isMissingNode()) p.set("coverage", cov.deepCopy());
                if (prevP == null) {
                    p.set("prices", Json.MAPPER.valueToTree(ep));
                    p.set("quotes", Json.MAPPER.valueToTree(q));
                    p.set("stones", Json.MAPPER.valueToTree(st));
                    p.set("stonePrices", Json.MAPPER.valueToTree(esp));
                    p.put("changed", 0);
                } else {
                    Map<String, Double> pd = diffFlat(prevP, ep);
                    Map<String, Double> qd = diffFlat(prevQ2, q);
                    Map<String, Double> sd = diffFlat(prevSt2, st);
                    Map<String, Double> spd = diffFlat(prevSp, esp);
                    if (!pd.isEmpty()) p.set("prices", Json.MAPPER.valueToTree(pd));
                    if (!qd.isEmpty()) p.set("quotes", Json.MAPPER.valueToTree(qd));
                    if (!sd.isEmpty()) p.set("stones", Json.MAPPER.valueToTree(sd));
                    if (!spd.isEmpty()) p.set("stonePrices", Json.MAPPER.valueToTree(spd));
                    p.put("changed", pd.size() + qd.size() + sd.size() + spd.size());
                }
                sp.add(p);
                prevP = ep; prevQ2 = q; prevSt2 = st; prevSp = esp;
            }
            serverDoc.set("points", sp);
            String text = Json.write(serverDoc);
            Path sf = trendsDir.resolve("servers").resolve(server.id).resolve(date + ".json");
            Json.writeAtomic(sf, text);
            serverTotalBytes += text.getBytes(StandardCharsets.UTF_8).length;
            serverCount++;
        }
        dayDoc.set("servers", dayServers);
        String dayText = Json.write(dayDoc);
        Json.writeAtomic(trendsDir.resolve("days").resolve(date + ".json"), dayText);
        meta.put("bytes", dayText.getBytes(StandardCharsets.UTF_8).length);
        meta.put("serverBytes", serverCount > 0 ? (int) Math.round((double) serverTotalBytes / serverCount) : 0);

        // 自定义区服没有本服报价时用目录基准价兜底。
        ObjectNode catDoc = Json.obj();
        catDoc.put("schemaVersion", 1);
        catDoc.put("date", date);
        catDoc.put("timezone", cfg.timezone);
        catDoc.put("server", "__catalog__");
        ArrayNode catPoints = Json.MAPPER.createArrayNode();
        Map<String, Double> prevP = null, prevSp = null;
        for (JsonNode s : snaps) {
            Map<String, Double> cp = flat(s.path("catalogPrices"));
            Map<String, Double> scp = flat(s.path("stoneCatalogPrices"));
            ObjectNode p = Json.obj();
            p.put("at", s.path("at").asText());
            p.put("source", s.path("source").asText("update"));
            if (prevP == null) {
                p.set("prices", Json.MAPPER.valueToTree(cp));
                p.set("stonePrices", Json.MAPPER.valueToTree(scp));
                p.put("changed", 0);
            } else {
                Map<String, Double> pd = diffFlat(prevP, cp);
                Map<String, Double> spd = diffFlat(prevSp, scp);
                if (!pd.isEmpty()) p.set("prices", Json.MAPPER.valueToTree(pd));
                if (!spd.isEmpty()) p.set("stonePrices", Json.MAPPER.valueToTree(spd));
                p.put("changed", pd.size() + spd.size());
            }
            catPoints.add(p);
            prevP = cp; prevSp = scp;
        }
        catDoc.set("points", catPoints);
        Json.writeAtomic(trendsDir.resolve("servers").resolve("__catalog__").resolve(date + ".json"), Json.write(catDoc));
    }

    private void rebuildHistoryIndex() {
        List<String> dates = new ArrayList<>();
        try (Stream<Path> s = Files.list(historyDir.resolve("days"))) {
            s.map(p -> p.getFileName().toString()).filter(n -> n.endsWith(".json"))
                    .map(n -> n.substring(0, n.length() - 5)).sorted().forEach(dates::add);
        } catch (IOException ignored) {}
        // 保留 31 天文件，但历史索引只暴露最近 queryDays（30）天。
        if (dates.size() > cfg.queryDays) dates = new ArrayList<>(dates.subList(dates.size() - cfg.queryDays, dates.size()));
        ObjectNode idx = Json.obj();
        idx.put("schemaVersion", 2);
        idx.put("timezone", cfg.timezone);
        String updated = "";
        int itemCount = itemCount();
        ArrayNode days = Json.MAPPER.createArrayNode();
        for (String date : dates) {
            Path f = historyDir.resolve("days").resolve(date + ".json");
            try {
                JsonNode day = Json.read(f);
                ObjectNode e = Json.obj();
                e.put("date", date);
                e.put("points", 1 + day.path("samples").size());
                e.put("baseAt", day.path("base").path("at").asText());
                e.put("lastAt", day.path("updatedAt").asText());
                e.put("bytes", Files.size(f));
                days.add(e);
                String last = day.path("updatedAt").asText("");
                if (last.compareTo(updated) > 0) updated = last;
                itemCount = day.path("itemCount").asInt(itemCount);
            } catch (Exception ignored) {}
        }
        idx.put("updatedAt", updated);
        idx.put("catalogVersion", cfg.catalogVersion);
        idx.put("itemCount", itemCount);
        idx.set("servers", Json.MAPPER.valueToTree(cfg.servers));
        idx.set("days", days);
        Json.writeAtomic(historyDir.resolve("index.json"), Json.pretty(idx));
    }

    private void updateManifest() {
        List<JsonNode> metas = new ArrayList<>();
        try (Stream<Path> s = Files.list(trendsDir.resolve("meta"))) {
            for (Path p : s.filter(f -> f.toString().endsWith(".json")).sorted().collect(Collectors.toList())) {
                try { metas.add(Json.read(p)); } catch (Exception ignored) {}
            }
        } catch (IOException ignored) {}
        metas.sort(Comparator.comparing(n -> n.path("date").asText("")));
        String latest = metas.isEmpty() ? "" : metas.get(metas.size() - 1).path("date").asText();
        LocalDate cutoff = null;
        if (!latest.isEmpty()) cutoff = LocalDate.parse(latest, DAY).minusDays(Math.max(1, cfg.queryDays) - 1L);
        ArrayNode days = Json.MAPPER.createArrayNode();
        int itemCount = itemCount();
        for (JsonNode m : metas) {
            String date = m.path("date").asText("");
            if (cutoff != null && date.compareTo(cutoff.format(DAY)) < 0) continue;
            days.add(m);
        }
        ObjectNode manifest = Json.obj();
        manifest.put("schemaVersion", 1);
        manifest.put("timezone", cfg.timezone);
        manifest.put("generatedAt", latest.isEmpty() ? "" : metas.get(metas.size() - 1).path("lastAt").asText(""));
        manifest.put("sourceUpdatedAt", latest.isEmpty() ? "" : metas.get(metas.size() - 1).path("lastAt").asText(""));
        manifest.put("catalogVersion", cfg.catalogVersion);
        manifest.put("itemCount", itemCount);
        manifest.put("maxDays", cfg.queryDays);
        manifest.set("servers", Json.MAPPER.valueToTree(cfg.servers));
        manifest.set("days", days);
        Json.writeAtomic(trendsDir.resolve("index.json"), Json.pretty(manifest));
    }

    private void cleanup() {
        LocalDate cutoff = LocalDate.now(Json.ZONE).minusDays(Math.max(1, cfg.retentionDays));
        try (Stream<Path> s = Files.list(snapshots)) {
            for (Path p : s.filter(Files::isDirectory).collect(Collectors.toList())) {
                String name = p.getFileName().toString();
                if (name.matches("\\d{4}-\\d{2}-\\d{2}") && LocalDate.parse(name, DAY).isBefore(cutoff)) {
                    deleteTree(p);
                }
            }
        } catch (IOException ignored) {}
        cleanJsonDir(historyDir.resolve("days"), cutoff);
        cleanJsonDir(trendsDir.resolve("days"), cutoff);
        cleanJsonDir(trendsDir.resolve("meta"), cutoff);
        try (Stream<Path> s = Files.list(trendsDir.resolve("servers"))) {
            for (Path dir : s.filter(Files::isDirectory).collect(Collectors.toList())) {
                cleanJsonDir(dir, cutoff);
            }
        } catch (IOException ignored) {}
        // 清理后索引可能仍含旧日期，重建一次。
        rebuildHistoryIndex();
        updateManifest();
    }

    private void cleanJsonDir(Path dir, LocalDate cutoff) {
        if (!Files.isDirectory(dir)) return;
        try (Stream<Path> s = Files.list(dir)) {
            for (Path p : s.collect(Collectors.toList())) {
                String n = p.getFileName().toString();
                if (n.endsWith(".json") && n.matches("\\d{4}-\\d{2}-\\d{2}\\.json")) {
                    String date = n.substring(0, 10);
                    if (LocalDate.parse(date, DAY).isBefore(cutoff)) {
                        try { Files.deleteIfExists(p); } catch (IOException ignored) {}
                    }
                }
            }
        } catch (IOException ignored) {}
    }

    private static void deleteTree(Path dir) {
        try (Stream<Path> s = Files.walk(dir)) {
            s.sorted(Comparator.reverseOrder()).forEach(p -> {
                try { Files.deleteIfExists(p); } catch (IOException ignored) {}
            });
        } catch (IOException ignored) {}
    }

    /* ---------- JSON map helpers ---------- */

    @SuppressWarnings("unchecked")
    private static Map<String, Map<String, Double>> nested(JsonNode node) {
        Map<String, Map<String, Double>> out = new LinkedHashMap<>();
        if (node == null || !node.isObject()) return out;
        node.fields().forEachRemaining(e -> {
            Map<String, Double> inner = new LinkedHashMap<>();
            if (e.getValue().isObject()) {
                e.getValue().fields().forEachRemaining(x -> {
                    if (x.getValue().isNumber()) inner.put(x.getKey(), x.getValue().asDouble());
                });
            }
            out.put(e.getKey(), inner);
        });
        return out;
    }

    private static Map<String, Double> flat(JsonNode node) {
        Map<String, Double> out = new LinkedHashMap<>();
        if (node == null || !node.isObject()) return out;
        node.fields().forEachRemaining(e -> { if (e.getValue().isNumber()) out.put(e.getKey(), e.getValue().asDouble()); });
        return out;
    }

    /** 嵌套 map 的增量：新增/变化写新值，消失写 null。 */
    private static Map<String, Object> diffNested(Map<String, Map<String, Double>> prev, Map<String, Map<String, Double>> cur) {
        Map<String, Object> out = new LinkedHashMap<>();
        Set<String> servers = new TreeSet<>();
        servers.addAll(prev.keySet());
        servers.addAll(cur.keySet());
        for (String server : servers) {
            Map<String, Double> p = prev.getOrDefault(server, Map.of());
            Map<String, Double> c = cur.getOrDefault(server, Map.of());
            Map<String, Double> diff = diffFlat(p, c);
            if (!diff.isEmpty()) out.put(server, diff);
        }
        return out;
    }

    private static Map<String, Double> diffFlat(Map<String, Double> prev, Map<String, Double> cur) {
        Map<String, Double> out = new LinkedHashMap<>();
        Set<String> keys = new TreeSet<>();
        keys.addAll(prev.keySet());
        keys.addAll(cur.keySet());
        for (String key : keys) {
            Double a = prev.get(key);
            Double b = cur.get(key);
            if (a == null && b == null) continue;
            if (a == null || b == null || Double.compare(a, b) != 0) out.put(key, b);
        }
        return out;
    }

    private static int countNested(Map<String, Object> map) {
        int n = 0;
        for (Object v : map.values()) {
            if (v instanceof Map) n += ((Map<?, ?>) v).size();
            else if (v != null) n++;
        }
        return n;
    }
}

package com.jx3.historytool;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/** 入口：加载配置，启动采集调度与 HTTP API。 */
public final class Main {
    public static void main(String[] args) throws Exception {
        Path configPath = Paths.get(System.getenv().getOrDefault("JX3_HISTORY_CONFIG", "config.json"));
        boolean collectOnce = false;
        Integer portOverride = null;
        for (int i = 0; i < args.length; i++) {
            String a = args[i];
            if ("--config".equals(a) && i + 1 < args.length) configPath = Paths.get(args[++i]);
            else if ("--collect-once".equals(a)) collectOnce = true;
            else if ("--port".equals(a) && i + 1 < args.length) portOverride = Integer.parseInt(args[++i]);
            else if ("--help".equals(a) || "-h".equals(a)) {
                System.out.println("Usage: java -jar history-tool.jar [--config config.json] [--port 18080] [--collect-once]");
                return;
            }
        }
        if (!Files.isRegularFile(configPath)) {
            System.err.println("config not found: " + configPath.toAbsolutePath());
            System.err.println("run: java -jar history-tool.jar --config config.json");
            System.exit(2);
        }
        Config cfg = Json.MAPPER.readValue(configPath.toFile(), Config.class);
        if (portOverride != null) cfg.port = portOverride;
        System.out.println("[main] config " + configPath.toAbsolutePath());
        System.out.println("[main] servers=" + cfg.servers.size() + " items=" + cfg.items.size() + " stones=" + cfg.stones.size());

        HistoryStore store = new HistoryStore(cfg);
        Collector collector = new Collector(cfg, store);

        if (collectOnce) {
            store.rebuildRecent();
            collector.collectSafe();
            System.out.println("[main] collect-once finished; data at " + Paths.get(cfg.dataDir).toAbsolutePath());
            return;
        }

        // 启动时后台补齐最近日期的索引/走势文件，不阻塞 API。
        Thread warmup = new Thread(store::rebuildRecent, "warmup");
        warmup.setDaemon(true);
        warmup.start();

        ApiServer api = new ApiServer(cfg, store, collector);
        api.start();

        ScheduledExecutorService scheduler = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "collector");
            t.setDaemon(true);
            return t;
        });
        long minutes = Math.max(1, cfg.collectIntervalMinutes);
        scheduler.scheduleWithFixedDelay(collector::collectSafe, 0, minutes, TimeUnit.MINUTES);

        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            System.out.println("[main] shutdown");
            scheduler.shutdownNow();
            api.stop();
        }));
        Thread.currentThread().join();
    }
}

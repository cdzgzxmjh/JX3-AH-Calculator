package com.jx3.historytool;

import java.util.ArrayList;
import java.util.List;

/** history_tool/config.json 的映射。字段全部使用公开字段，便于 Jackson 直接绑定。 */
public class Config {
    public int port = 18080;
    public String bind = "0.0.0.0";
    public String dataDir = "data";
    public int retentionDays = 31;
    public int queryDays = 30;
    public int collectIntervalMinutes = 30;
    public int collectTimeoutSeconds = 30;
    public String auctionUrl = "https://next2.jx3box.com/api/auction/";
    public String userAgent = "jx3-history-tool/1.0";
    public int batchSize = 263;
    public int minSample = 5;
    public double maxRatio = 8.0;
    public double maxItemGold = 100000.0;
    public double maxStoneGold = 10000000.0;
    public String primaryServerId = "s_mengjiangnan";
    public String catalogVersion = "v3.11-recipe-output";
    public int itemCount = 0;
    public String timezone = "Asia/Shanghai";
    /** 可选：POST /api/collect 的管理令牌；为空则允许本机/任意来源触发。 */
    public String adminToken = "";
    public List<Server> servers = new ArrayList<>();
    public List<Item> items = new ArrayList<>();
    public List<Stone> stones = new ArrayList<>();

    public static class Server {
        public String id;
        public String name;
        public String region;
    }

    public static class Item {
        public String id;
        public String gameKey;
        public String name;
        public double base;
    }

    public static class Stone {
        public int level;
        public String itemId;
        public String name;
        public double base;
    }
}

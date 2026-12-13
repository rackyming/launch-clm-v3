export const REGIONS = [
  { id: "northeast", name: "东北", x: 78, y: 22 },
  { id: "north", name: "华北", x: 64, y: 34 },
  { id: "northwest", name: "西北", x: 32, y: 36 },
  { id: "east", name: "华东", x: 74, y: 48 },
  { id: "central", name: "华中", x: 58, y: 54 },
  { id: "southwest", name: "西南", x: 40, y: 64 },
  { id: "south", name: "华南", x: 60, y: 74 },
  { id: "overseas", name: "海外", x: 88, y: 80 },
] as const;

export type RegionId = (typeof REGIONS)[number]["id"];

export function regionOf(blob: string) {
  const text = blob || "";
  if (/海外|overseas/i.test(text)) return "overseas";
  if (/华南|深圳|广州|珠海/.test(text)) return "south";
  if (/华东|上海|杭州|南京|苏州/.test(text)) return "east";
  if (/东北|沈阳|大连|哈尔滨|长春/.test(text)) return "northeast";
  if (/华北|北京|天津/.test(text)) return "north";
  if (/西北|西安|兰州|乌鲁木齐/.test(text)) return "northwest";
  if (/西南|成都|重庆|昆明/.test(text)) return "southwest";
  if (/华中|武汉|长沙|郑州/.test(text)) return "central";
  if (/总部|集团总部|元征科技|深圳市元征/.test(text)) return "south";
  return "unassigned";
}

export function regionName(id: string) {
  return REGIONS.find((region) => region.id === id)?.name || id;
}

function dayKey(date: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export function buildGeo(rows: { createdAt: Date; region: string; assigneeRegion?: string }[], now = new Date()) {
  const counts = new Map(REGIONS.map((region) => [region.id, 0]));
  const flowCounts = new Map<string, number>();
  const spark = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(now.getTime() - (6 - index) * 86400000);
    return { day: dayKey(date), count: 0 };
  });
  let unassigned = 0;
  for (const row of rows) {
    if (row.region === "unassigned" || !counts.has(row.region as RegionId)) unassigned += 1;
    else counts.set(row.region as RegionId, (counts.get(row.region as RegionId) || 0) + 1);
    const dest = row.assigneeRegion;
    if (row.region !== "unassigned" && dest && dest !== "unassigned" && dest !== row.region && counts.has(dest as RegionId)) {
      const key = `${row.region}>${dest}`;
      flowCounts.set(key, (flowCounts.get(key) || 0) + 1);
    }
    const bucket = spark.find((item) => item.day === dayKey(row.createdAt));
    if (bucket) bucket.count += 1;
  }
  return {
    nodes: REGIONS.map((region) => ({ ...region, count: counts.get(region.id) || 0 })),
    flows: [...flowCounts.entries()].map(([key, count]) => {
      const [from, to] = key.split(">");
      return { from, to, count };
    }),
    spark: spark.map((item) => item.count),
    unassigned,
  };
}

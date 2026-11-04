// Prints the steps upload audit trail (written by POST /api/steps), newest first.
// Usage: npm run steps:log            (last 50 uploads)
//        npm run steps:log -- 200     (last 200)
const { UPSTASH_REDIS_REST_URL: url, UPSTASH_REDIS_REST_TOKEN: token } = process.env;
if (!url || !token) {
  console.error("Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN in .env.local first.");
  process.exit(1);
}

const limit = Number(process.argv[2]) || 50;
const res = await fetch(url, {
  method: "POST",
  headers: { Authorization: `Bearer ${token}` },
  body: JSON.stringify(["LRANGE", "steps:log", "0", String(limit - 1)]),
});
if (!res.ok) {
  console.error(`Upstash ${res.status}: ${await res.text()}`);
  process.exit(1);
}
const entries = (await res.json()).result.map((s) => JSON.parse(s));

if (entries.length === 0) {
  console.log("No uploads logged yet. Entries appear after the first upload to the updated site.");
  process.exit(0);
}

const time = (iso) =>
  new Date(iso).toLocaleString("en-GB", {
    timeZone: "Europe/London",
    weekday: "short",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
const gap = (ms) => {
  const min = Math.round(ms / 60_000);
  return min < 60 ? `${min}m` : `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, "0")}m`;
};

console.log(`Last ${entries.length} uploads (newest first, UK time)\n`);
console.log("when                  trigger     steps (day)        gap since previous");
entries.forEach((e, i) => {
  const previous = entries[i + 1];
  const since = previous ? gap(Date.parse(e.at) - Date.parse(previous.at)) : "";
  console.log(
    `${time(e.at).padEnd(22)}${e.trigger.padEnd(12)}${String(e.latestSteps).padStart(6)} (${e.latestDate})  ${since}`,
  );
});

// Summary for the last 24 hours: is the hourly job actually running?
const dayAgo = Date.now() - 86_400_000;
const recent = entries.filter((e) => Date.parse(e.at) >= dayAgo);
const scheduled = recent.filter((e) => e.trigger === "scheduled").map((e) => Date.parse(e.at));
const gaps = scheduled.slice(0, -1).map((t, i) => t - scheduled[i + 1]).sort((a, b) => a - b);
console.log("\nLast 24 hours");
console.log(`  uploads: ${recent.length} (scheduled ${scheduled.length}, manual ${recent.filter((e) => e.trigger === "manual").length})`);
if (gaps.length) {
  console.log(`  scheduled gap: typical ${gap(gaps[Math.floor(gaps.length / 2)])}, longest ${gap(gaps.at(-1))}`);
}

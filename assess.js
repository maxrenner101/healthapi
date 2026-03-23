const API_KEY = "ak_86dbfd505b54e98a38e575265ce8269dce22b246c268240f";
const BASE = "https://assessment.ksensetech.com/api";
const HEADERS = { "x-api-key": API_KEY };

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function fetchRetry(url, opts, retries = 6) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, opts);
      if (res.ok) return res;
    } catch {}
    await sleep(Math.min(1000 * 2 ** i, 8000));
  }
  throw new Error("failed: " + url);
}

async function fetchAllPatients() {
  const seen = new Map();
  let page = 1;
  while (true) {
    const res = await fetchRetry(`${BASE}/patients?page=${page}&limit=20`, { headers: HEADERS });
    const json = await res.json();
    for (const p of json.data || []) seen.set(p.patient_id, p);
    if (!json.pagination?.hasNext || !json.data?.length) break;
    page++;
    await sleep(400);
  }
  return [...seen.values()];
}

function parseBP(raw) {
  if (raw == null || raw === "") return null;
  const m = String(raw).trim().match(/^(\d+)\s*\/\s*(\d+)$/);
  return m ? { sys: +m[1], dia: +m[2] } : null;
}

function parseNum(raw) {
  if (raw == null || raw === "") return null;
  const n = typeof raw === "number" ? raw : parseFloat(raw);
  return isNaN(n) ? null : n;
}

function scoreBP(raw) {
  const bp = parseBP(raw);
  if (!bp) return { pts: 0, bad: true };
  const { sys, dia } = bp;
  if (sys >= 140 || dia >= 90) return { pts: 4, bad: false };
  if (sys >= 130 || dia >= 80) return { pts: 3, bad: false };
  if (sys >= 120 && dia < 80) return { pts: 2, bad: false };
  return { pts: 1, bad: false };
}

function scoreTemp(raw) {
  const t = parseNum(raw);
  if (t == null) return { pts: 0, bad: true };
  if (t >= 101.0) return { pts: 2, bad: false };
  if (t >= 99.6) return { pts: 1, bad: false };
  return { pts: 0, bad: false };
}

function scoreAge(raw) {
  const a = parseNum(raw);
  if (a == null) return { pts: 0, bad: true };
  return { pts: a > 65 ? 2 : 1, bad: false };
}

async function main() {
  const patients = await fetchAllPatients();
  console.log(`fetched ${patients.length} patients\n`);

  const highRisk = [], fever = [], dataQuality = [];

  for (const p of patients) {
    const bp = scoreBP(p.blood_pressure);
    const temp = scoreTemp(p.temperature);
    const age = scoreAge(p.age);
    const total = bp.pts + temp.pts + age.pts;
    const bad = bp.bad || temp.bad || age.bad;

    if (total >= 4) highRisk.push(p.patient_id);
    const t = parseNum(p.temperature);
    if (t != null && t >= 99.6) fever.push(p.patient_id);
    if (bad) dataQuality.push(p.patient_id);

    console.log(`${p.patient_id}: ${total} (bp=${bp.pts} t=${temp.pts} a=${age.pts})${bad ? " [BAD]" : ""}`);
  }

  console.log(`\nhigh_risk: ${highRisk.length}, fever: ${fever.length}, data_quality: ${dataQuality.length}`);

  const res = await fetchRetry(`${BASE}/submit-assessment`, {
    method: "POST",
    headers: { ...HEADERS, "Content-Type": "application/json" },
    body: JSON.stringify({ high_risk_patients: highRisk, fever_patients: fever, data_quality_issues: dataQuality }),
  });
  console.log("\n" + JSON.stringify(await res.json(), null, 2));
}

main().catch(console.error);

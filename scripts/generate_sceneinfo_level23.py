import json, random, os, re
from datetime import datetime, timedelta

# === 自动定位路径 ===
ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DATA_DIR = os.path.join(ROOT_DIR, "public", "data", "SCENE_09242025_NYC_5thAve_001")

SRC_PATH = os.path.join(DATA_DIR, "scene_info_org.json")
OUT_PATH = os.path.join(DATA_DIR, "scene_info.json")

print(f"🔍 输入文件:  {SRC_PATH}")
print(f"📝 输出文件:  {OUT_PATH}\n")

# === 随机扰动函数 ===
def jitter(val, pct=0.05):
    return round(val * (1 + random.uniform(-pct, pct)), 4)

# === 生成全局时间序列 ===
def generate_global_series(start_time, duration=60, freq_hz=1):
    """生成全局 1Hz 曲线"""
    start = datetime.fromisoformat(start_time.replace("Z", "+00:00"))
    series = []
    for i in range(duration):
        t = start + timedelta(seconds=i)
        series.append({
            "t": t.isoformat().replace("+00:00", "Z"),
            "speed": round(10 + random.uniform(-2, 4), 2),
            "acc_x": round(random.uniform(-0.02, 0.03), 4),
            "acc_y": round(random.uniform(-0.02, 0.03), 4),
            "gyro_z": round(random.uniform(0.01, 0.06), 4)
        })
    return {"sampling_hz": freq_hz, "signals": series}

# === 生成局部曲线（每事件）===
def generate_local_series(event_time, global_series):
    """提取 ±5 秒的局部序列"""
    event_dt = datetime.fromisoformat(event_time.replace("Z", "+00:00"))
    local = []
    for s in global_series:
        t = datetime.fromisoformat(s["t"].replace("Z", "+00:00"))
        dt = (t - event_dt).total_seconds()
        if -5 <= dt <= 5:
            local.append({
                "t": s["t"],
                "dt": round(dt, 1),
                "speed": jitter(s["speed"], 0.08),
                "acc_x": jitter(s["acc_x"], 0.2),
                "acc_y": jitter(s["acc_y"], 0.2),
                "gyro_z": jitter(s["gyro_z"], 0.2)
            })
    return local

# === 计算局部指标 ===
def generate_local_metrics(local_series):
    speeds = [p["speed"] for p in local_series]
    acc_mag = [abs(p["acc_x"]) + abs(p["acc_y"]) for p in local_series]
    gyros = [abs(p["gyro_z"]) for p in local_series]
    return {
        "avg_speed": round(sum(speeds)/len(speeds), 2),
        "max_speed": round(max(speeds), 2),
        "accel_peak": round(max(acc_mag), 4),
        "gyro_peak": round(max(gyros), 4)
    }

# === 美化 signals 输出 ===
def dump_json_pretty_with_signals(obj, path):
    text = json.dumps(obj, indent=2, ensure_ascii=False)
    pattern = re.compile(r'"signals": \[(.*?)\]', re.S)

    def format_signals_block(m):
        inner = m.group(1)
        objs = re.findall(r'\{.*?\}', inner)
        lines = ["    " + o for o in objs]
        return '"signals": [\n' + ",\n".join(lines) + "\n  ]"

    text = pattern.sub(format_signals_block, text)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)

# === 主逻辑 ===
if not os.path.exists(SRC_PATH):
    raise FileNotFoundError(f"❌ 找不到源文件：{SRC_PATH}")

with open(SRC_PATH, "r", encoding="utf-8") as f:
    data = json.load(f)

# === Step 1: 生成全局 time_series ===
data["time_series"] = generate_global_series(data["time_window"]["start_time"])

# === Step 2: 为每个事件生成局部曲线 ===
for ev in data["events"]:
    ev["position"]["lat"] = round(ev["position"]["lat"] + random.uniform(-0.0006, 0.0006), 6)
    ev["position"]["lon"] = round(ev["position"]["lon"] + random.uniform(-0.0006, 0.0006), 6)

    local_series = generate_local_series(ev["time"], data["time_series"]["signals"])
    ev["local_series"] = {"sampling_hz": 1, "signals": local_series}
    ev["local_metrics"] = generate_local_metrics(local_series)

# === Step 3: 更新元信息 ===
data["schema_version"] = "2.3"
data["last_update"] = datetime.utcnow().isoformat() + "Z"

# === Step 4: 写出文件 ===
dump_json_pretty_with_signals(data, OUT_PATH)

print("✅ 已生成新版 Level-2.3 文件：scene_info.json")
print(f"事件数量: {len(data['events'])}")
print(f"时间窗口: {data['time_window']['start_time']} - {data['time_window']['end_time']}")

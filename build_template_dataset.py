import os, json, shutil, random
from datetime import datetime, timedelta

BASE_DIR = os.path.join(os.getcwd(), "public","data")

SOURCE_SCENE = "SCENE_09242025_NYC_5thAve_001"
NEW_SCENES = [
    "SCENE_09242025_NYC_5thAve_002",
    "SCENE_09242025_NYC_5thAve_003"
]

def write_json(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)

def generate_random_event(time_base: datetime, lat: float, lon: float):
    """随机生成事件"""
    types = ["Pothole", "Crack", "Uneven manhole", "Sudden braking", "GPS drift"]
    t = time_base + timedelta(seconds=random.randint(2, 18))
    return {
        "timestamp": t.isoformat() + "Z",
        "events": [{
            "type": random.choice(types),
            "score": round(random.uniform(0.6, 0.95), 2),
            "lat": lat + random.uniform(-0.0005, 0.0005),
            "lon": lon + random.uniform(-0.0005, 0.0005)
        }]
    }

def duplicate_scene(src_scene, new_scene):
    src_path = os.path.join(BASE_DIR, src_scene)
    dst_path = os.path.join(BASE_DIR, new_scene)
    os.makedirs(dst_path, exist_ok=True)

    # 复制静态结构
    for sub in ["frames", "annotations", "gps/parsed", "imu/parsed"]:
        src_sub = os.path.join(src_path, sub)
        dst_sub = os.path.join(dst_path, sub)
        if os.path.exists(src_sub):
            shutil.copytree(src_sub, dst_sub, dirs_exist_ok=True)

    # 复制索引文件
    for fn in ["frames_index.json", "annotations_index.json"]:
        src_file = os.path.join(src_path, fn)
        dst_file = os.path.join(dst_path, fn)
        if os.path.exists(src_file):
            shutil.copy(src_file, dst_file)

    # 更新 scene_info.json
    new_start = datetime.utcnow() + timedelta(minutes=random.randint(0, 10))
    scene_info = {
        "scene_id": new_scene,
        "start_time": new_start.isoformat() + "Z",
        "end_time": (new_start + timedelta(seconds=20)).isoformat() + "Z",
        "geo_bounds": {"lat_min": 40.692, "lat_max": 40.696, "lon_min": -73.987, "lon_max": -73.982},
        "summary": {
            "total_events": 3,
            "avg_speed_kmh": round(random.uniform(15, 25), 1),
            "max_speed_kmh": round(random.uniform(25, 35), 1),
            "duration_sec": 20
        }
    }
    write_json(os.path.join(dst_path, "scene_info.json"), scene_info)

    # 更新 annotations 内容
    ann_dir = os.path.join(dst_path, "annotations")
    if os.path.exists(ann_dir):
        events = [generate_random_event(new_start, 40.6945, -73.9832) for _ in range(3)]
        for i, ev in enumerate(events):
            write_json(os.path.join(ann_dir, f"{i:06d}.json"), ev)

    print(f"✅ Created {new_scene}")

def main():
    if not os.path.exists(os.path.join(BASE_DIR, SOURCE_SCENE)):
        print(f"❌ Source scene not found: {SOURCE_SCENE}")
        return

    for scene in NEW_SCENES:
        duplicate_scene(SOURCE_SCENE, scene)

    # 更新全局 index.json
    index_path = os.path.join(BASE_DIR, "index.json")
    index = {"scenes": []}
    for scene in sorted([d for d in os.listdir(BASE_DIR) if d.startswith("SCENE_")]):
        scene_path = os.path.join(BASE_DIR, scene, "scene_info.json")
        if os.path.exists(scene_path):
            info = json.load(open(scene_path))
            index["scenes"].append({
                "scene_id": scene,
                "area": "5th Avenue",
                "start_time": info.get("start_time"),
                "end_time": info.get("end_time"),
                "operator": "DataTeam"
            })
    write_json(index_path, index)
    print("\n🎯 All scenes ready! index.json updated.")

if __name__ == "__main__":
    main()

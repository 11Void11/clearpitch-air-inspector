import os
import zipfile

ROOT = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(ROOT)


def build(out_name, files):
    out = os.path.join(ROOT, out_name)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for src, arc in files:
            z.write(src, arc)
    with zipfile.ZipFile(out) as z:
        print(out_name, z.namelist())
    print("built", out, os.path.getsize(out), "bytes")


build("fetch.zip", [
    (os.path.join(ROOT, "lambda", "fetch_stations", "lambda_function.py"),
     "lambda_function.py"),
])

build("api.zip", [
    (os.path.join(ROOT, "lambda", "api", "lambda_function.py"), "lambda_function.py"),
    (os.path.join(REPO, "backend", "server.py"), "backend/server.py"),
    (os.path.join(REPO, "backend", "logic.py"), "backend/logic.py"),
    (os.path.join(REPO, "history_pm25.csv"), "history_pm25.csv"),
    (os.path.join(REPO, "calibration.json"), "calibration.json"),
    (os.path.join(REPO, "snapshot.json"), "snapshot.json"),  # import-time bootstrap only
])
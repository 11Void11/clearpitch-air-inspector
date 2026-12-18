import os
import zipfile

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, "lambda", "fetch_stations", "lambda_function.py")
OUT = os.path.join(ROOT, "fetch.zip")

with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as z:
    z.write(SRC, "lambda_function.py")

with zipfile.ZipFile(OUT) as z:
    print(z.namelist())
print("built", OUT, os.path.getsize(OUT), "bytes")
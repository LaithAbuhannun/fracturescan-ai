# Run this script to test the API endpoints. Make sure the FastAPI server is running before executing this script.

import requests
import json
import os

url = "http://localhost:9123"

# 1. Ping
r = requests.get(url + "/ping")
print("Ping:", r.json())
print("-" * 40)

# 2. Run predict on every image in the Test folder
image_extensions = (".jpg", ".jpeg", ".png", ".webp")
test_folder = "Test"

for filename in os.listdir(test_folder):
    if not filename.lower().endswith(image_extensions):
        continue

    filepath = os.path.join(test_folder, filename)

    with open(filepath, "rb") as f:
        response = requests.post(
            url + "/predict",
            files={"file": (filename, f, "image/jpeg")}
        )

    print(f"File: {filename}")
    print(f"Status: {response.status_code}")
    print(f"Response: {json.dumps(response.json(), indent=2)}")
    print("-" * 40)
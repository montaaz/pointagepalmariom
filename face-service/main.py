"""
Face ID service for the employee space (FastAPI).

It answers one question: "what is the face signature of this photo?".
The application (Next.js) keeps the signature of each employee and compares
signatures itself; this service stores nothing and keeps no photo.

Models (OpenCV Zoo, free): YuNet for detection, SFace for recognition.
    ./get_models.sh
    uvicorn main:app --host 127.0.0.1 --port 8090

Listen on 127.0.0.1 only: the service is called by the application, never by
a phone. FACE_SERVICE_KEY (same value on both sides) must be set in production.
"""
import base64
import hmac
import os
from pathlib import Path

import cv2
import numpy as np
from fastapi import FastAPI, Header
from fastapi.responses import JSONResponse
from pydantic import BaseModel

HERE = Path(__file__).resolve().parent
DET = HERE / "models" / "face_detection_yunet_2023mar.onnx"
REC = HERE / "models" / "face_recognition_sface_2021dec.onnx"
KEY = os.environ.get("FACE_SERVICE_KEY", "")
MIN_FACE = int(os.environ.get("FACE_MIN_SIZE", "90"))        # pixels, on the resized photo
MIN_SCORE = float(os.environ.get("FACE_MIN_SCORE", "0.85"))
MAX_SIDE = 960

app = FastAPI(title="Face ID", docs_url=None, redoc_url=None, openapi_url=None)
recognizer = cv2.FaceRecognizerSF.create(str(REC), "")


class Photo(BaseModel):
    image: str


def no(message: str, status: int = 422):
    return JSONResponse({"ok": False, "message": message}, status_code=status)


@app.get("/health")
def health():
    return {"ok": True}


def read_photo(photo: "Photo", max_side: int):
    raw = photo.image.split(",", 1)[-1]
    if len(raw) > 6_000_000:
        return None, no("Photo trop lourde.", 413)
    try:
        data = np.frombuffer(base64.b64decode(raw, validate=False), dtype=np.uint8)
        img = cv2.imdecode(data, cv2.IMREAD_COLOR)
    except Exception:
        img = None
    if img is None:
        return None, no("Photo illisible.")
    h, w = img.shape[:2]
    scale = max_side / max(h, w)
    if scale < 1:
        img = cv2.resize(img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)
    return img, None


def pose(face):
    """Rough head turn from the 5 YuNet points: yaw (left/right) and pitch (up/down), about 0 when facing."""
    re, le, nose = face[4:6], face[6:8], face[8:10]
    rm, lm = face[10:12], face[12:14]
    eye = (re + le) / 2
    mouth = (rm + lm) / 2
    span = float(np.linalg.norm(le - re)) or 1.0
    yaw = (float(nose[0]) - (float(eye[0]) + float(mouth[0])) / 2) / span
    height = float(mouth[1] - eye[1]) or 1.0
    pitch = float(nose[1] - eye[1]) / height
    return round(yaw, 3), round(pitch, 3)


@app.post("/probe")
def probe(photo: Photo, x_face_key: str = Header(default="")):
    """Live guidance while scanning: is there one face, where, and how is the head turned. No signature."""
    if KEY and not hmac.compare_digest(x_face_key, KEY):
        return no("Accès refusé.", 401)
    img, err = read_photo(photo, 640)
    if err:
        return err
    h, w = img.shape[:2]
    detector = cv2.FaceDetectorYN.create(str(DET), "", (w, h), 0.7, 0.3, 20)
    _, faces = detector.detect(img)
    if faces is None or len(faces) == 0:
        return {"ok": True, "face": False, "message": "Placez votre visage dans le cercle."}
    if len(faces) > 1:
        return {"ok": True, "face": False, "message": "Une seule personne doit être visible."}
    f = faces[0]
    yaw, pitch = pose(f)
    dark = float(np.mean(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY))) < 45
    return {"ok": True, "face": True, "yaw": yaw, "pitch": pitch,
            "cx": round(float(f[0] + f[2] / 2) / w, 3), "cy": round(float(f[1] + f[3] / 2) / h, 3),
            "size": round(float(f[2]) / w, 3), "dark": dark}


@app.post("/embed")
def embed(photo: Photo, x_face_key: str = Header(default="")):
    if KEY and not hmac.compare_digest(x_face_key, KEY):
        return no("Accès refusé.", 401)
    img, err = read_photo(photo, MAX_SIDE)
    if err:
        return err
    h, w = img.shape[:2]

    detector = cv2.FaceDetectorYN.create(str(DET), "", (w, h), MIN_SCORE, 0.3, 50)
    _, faces = detector.detect(img)
    if faces is None or len(faces) == 0:
        return no("Aucun visage détecté. Placez votre visage dans le cercle, face à la lumière.")
    faces = [f for f in faces if min(f[2], f[3]) >= MIN_FACE]
    if len(faces) == 0:
        return no("Rapprochez-vous : le visage est trop petit sur la photo.")
    if len(faces) > 1:
        return no("Une seule personne doit être visible sur la photo.")
    face = faces[0]
    if float(np.mean(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY))) < 45:
        return no("Photo trop sombre. Placez-vous face à la lumière.")

    aligned = recognizer.alignCrop(img, face)
    vector = recognizer.feature(aligned).flatten()
    norm = float(np.linalg.norm(vector)) or 1.0
    return {"ok": True, "vector": [round(float(x) / norm, 6) for x in vector], "score": round(float(face[-1]), 3)}

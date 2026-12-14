#!/usr/bin/env bash
# Downloads the two free OpenCV Zoo models used by the Face ID service.
set -euo pipefail
cd "$(dirname "$0")" && mkdir -p models
base="https://github.com/opencv/opencv_zoo/raw/main/models"
[ -s models/face_detection_yunet_2023mar.onnx ] || curl -fL -o models/face_detection_yunet_2023mar.onnx "$base/face_detection_yunet/face_detection_yunet_2023mar.onnx"
[ -s models/face_recognition_sface_2021dec.onnx ] || curl -fL -o models/face_recognition_sface_2021dec.onnx "$base/face_recognition_sface/face_recognition_sface_2021dec.onnx"
ls -la models

export interface PythonServerFile {
  path: string;
  language: 'python' | 'toml' | 'text' | 'dockerfile' | 'yaml' | 'markdown' | 'env';
  summary: string;
  content: string;
}

export const PYTHON_SERVER_FILES: PythonServerFile[] = [
  {
    path: 'README.md',
    language: 'markdown',
    summary: 'Setup, architecture, RTSP ingestion, and API documentation',
    content: `# sentinelvision-python-server

Production-ready FastAPI + OpenCV + ONNX/YOLOv8 computer vision inference server for real-time RTSP/NVR streams, USB webcams, HSE PPE compliance, smoking detection, face attendance recognition, and polygon ROI intrusion alerts.

## Features

- **Multi-Stream NVR & RTSP Ingestion**: Built-in RTSP presets for Hikvision, Dahua, Uniview, Axis, Reolink, and ONVIF NVRs with threaded \`cv2.VideoCapture\` workers and credential masking.
- **Pluggable AI Analytics**: Supports Ultralytics YOLOv8 (\`.pt\` / \`.onnx\`) for Motion, HSE PPE (\`hardhat\`, \`safety_vest\`, \`missing_hardhat\`, \`missing_vest\`), Smoking (\`smoking\`, \`cigarette\`), and Face Attendance recognition, with OpenCV HOG CPU fallback.
- **Polygon ROI Intrusion Engine**: Point-in-polygon evaluation (\`cv2.pointPolygonTest\`) on bounding-box centroids and base points to trigger zone alerts.
- **REST + MJPEG + WebSocket**: Stream live annotated MJPEG video over HTTP, inspect single frames via \`POST /api/v1/analyze\`, import NVR channels via \`POST /api/v1/nvr/import\`, and receive real-time JSON alerts on \`/ws/events\`.

## Quickstart

\`\`\`bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
\`\`\`

## Docker Deployment

\`\`\`bash
docker compose up --build -d
\`\`\`

## Key Endpoints

| Method | Path | Description |
| :--- | :--- | :--- |
| \`GET\` | \`/api/v1/health\` | Runtime telemetry, active stream counts, and model readiness |
| \`GET\` | \`/api/v1/streams\` | List registered RTSP/webcam streams |
| \`POST\` | \`/api/v1/streams\` | Register and start a new camera worker |
| \`GET\` | \`/api/v1/streams/{id}/mjpeg\` | Live MJPEG stream with bounding-box & ROI overlays |
| \`POST\` | \`/api/v1/analyze\` | Run synchronous object detection on an uploaded image |
| \`GET\` | \`/api/v1/zones\` | List configured ROI intrusion polygons |
| \`POST\` | \`/api/v1/zones\` | Create or update a normalized polygon zone |
| \`WS\` | \`/ws/events\` | Live detection and zone-violation event stream |
`,
  },
  {
    path: 'requirements.txt',
    language: 'text',
    summary: 'Pinned Python runtime dependencies for FastAPI, OpenCV, and ONNX',
    content: `fastapi>=0.115.0
uvicorn[standard]>=0.32.0
opencv-python-headless>=4.10.0.84
numpy>=1.26.4
onnxruntime>=1.19.2
ultralytics>=8.3.0
pydantic>=2.9.2
pydantic-settings>=2.6.0
python-multipart>=0.0.17
websockets>=13.1
httpx>=0.27.2
pytest>=8.3.3
`,
  },
  {
    path: 'pyproject.toml',
    language: 'toml',
    summary: 'Project metadata, Ruff linting rules, and Pytest configuration',
    content: `[project]
name = "sentinelvision-python-server"
version = "1.0.0"
description = "FastAPI + OpenCV + ONNX real-time computer vision inference server"
readme = "README.md"
requires-python = ">=3.11"
dependencies = [
  "fastapi>=0.115.0",
  "uvicorn[standard]>=0.32.0",
  "opencv-python-headless>=4.10.0.84",
  "numpy>=1.26.4",
  "onnxruntime>=1.19.2",
  "pydantic>=2.9.2",
  "pydantic-settings>=2.6.0",
  "python-multipart>=0.0.17",
]

[tool.pytest.ini_options]
testpaths = ["tests"]
pythonpath = ["."]

[tool.ruff]
line-length = 100
target-version = "py311"
`,
  },
  {
    path: '.env.example',
    language: 'env',
    summary: 'Environment variables for host binding, model weights, and webhooks',
    content: `SV_HOST=0.0.0.0
SV_PORT=8000
SV_MODEL_PATH=weights/yolov8n.onnx
SV_CONFIDENCE_THRESHOLD=0.45
SV_MAX_FPS=15
SV_RECONNECT_DELAY_SEC=3.0
SV_WEBHOOK_URL=
SV_CORS_ORIGINS=["http://localhost:3000","http://127.0.0.1:3000"]
`,
  },
  {
    path: 'Dockerfile',
    language: 'dockerfile',
    summary: 'Slim Python 3.11 container with OpenCV system libraries and healthcheck',
    content: `FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \\
    PYTHONUNBUFFERED=1

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \\
    libgl1 \\
    libglib2.0-0 \\
    ffmpeg \\
    curl \\
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app
COPY .env.example ./.env

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \\
  CMD curl -f http://localhost:8000/api/v1/health || exit 1

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
`,
  },
  {
    path: 'docker-compose.yml',
    language: 'yaml',
    summary: 'Compose stack mounting model weights and exposing port 8000',
    content: `services:
  sentinelvision:
    build:
      context: .
      dockerfile: Dockerfile
    container_name: sentinelvision-python-server
    restart: unless-stopped
    ports:
      - "8000:8000"
    env_file:
      - .env
    volumes:
      - ./weights:/app/weights:ro
      - ./snapshots:/app/snapshots
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:8000/api/v1/health"]
      interval: 30s
      timeout: 5s
      retries: 3
`,
  },
  {
    path: 'app/__init__.py',
    language: 'python',
    summary: 'Package marker for sentinelvision application modules',
    content: `"""SentinelVision Python inference server package."""
`,
  },
  {
    path: 'app/config.py',
    language: 'python',
    summary: 'Typed Pydantic Settings configuration loaded from environment',
    content: `from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "sentinelvision-python-server"
    host: str = "0.0.0.0"
    port: int = 8000
    model_path: str = "weights/yolov8n.onnx"
    confidence_threshold: float = 0.45
    max_fps: int = 15
    reconnect_delay_sec: float = 3.0
    webhook_url: str = ""
    cors_origins: list[str] = ["http://localhost:3000", "http://127.0.0.1:3000"]

    model_config = SettingsConfigDict(
        env_prefix="SV_",
        env_file=".env",
        extra="ignore",
    )


@lru_cache
def get_settings() -> Settings:
    return Settings()
`,
  },
  {
    path: 'app/models.py',
    language: 'python',
    summary: 'Pydantic schemas for streams, ROI polygons, detections, and alerts',
    content: `from datetime import datetime, timezone
from typing import Literal
from pydantic import BaseModel, Field


class ZonePoint(BaseModel):
    x: float = Field(..., ge=0.0, le=1.0)
    y: float = Field(..., ge=0.0, le=1.0)


class RoiZoneCreate(BaseModel):
    stream_id: str
    name: str = Field(..., min_length=1, max_length=80)
    severity: Literal["warning", "alert"] = "alert"
    points: list[ZonePoint] = Field(..., min_length=3)
    classes: list[str] = Field(default_factory=lambda: ["person", "vehicle", "forklift"])
    enabled: bool = True


class RoiZone(RoiZoneCreate):
    id: str


class NvrImportRequest(BaseModel):
    vendor: Literal["hikvision", "dahua", "uniview", "axis", "reolink", "onvif", "custom"] = "hikvision"
    host: str = Field(..., min_length=1)
    port: int = Field(default=554, ge=1, le=65535)
    username: str = ""
    password: str = ""
    channel_start: int = Field(default=1, ge=1, le=32)
    channel_end: int = Field(default=1, ge=1, le=32)
    subtype: Literal["main", "sub"] = "main"
    custom_path: str = "/live"
    ai_modules: list[str] = Field(default_factory=lambda: ["motion", "hse_ppe", "smoking"])


class StreamCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    location: str = Field(default="Facility Perimeter", max_length=120)
    rtsp_url: str = Field(..., min_length=1)
    fps: int = Field(default=15, ge=1, le=60)
    confidence_threshold: float = Field(default=0.45, ge=0.1, le=0.95)
    target_classes: list[str] = Field(
        default_factory=lambda: [
            "person",
            "vehicle",
            "forklift",
            "hardhat",
            "safety_vest",
            "missing_hardhat",
            "missing_vest",
            "smoking",
        ]
    )
    ai_modules: list[str] = Field(default_factory=lambda: ["motion", "hse_ppe", "smoking"])
    enabled: bool = True


class StreamOut(StreamCreate):
    id: str
    status: Literal["active", "paused", "error"] = "active"
    last_frame_at: datetime | None = None


class DetectionBox(BaseModel):
    id: str
    label: str
    confidence: float = Field(..., ge=0.0, le=1.0)
    bbox: tuple[float, float, float, float]  # (ymin, xmin, ymax, xmax) normalized
    zone_violation: str | None = None
    category: Literal["motion", "hse_ppe", "smoking", "face_attendance", "intrusion"] = "motion"


class DetectionEvent(BaseModel):
    id: str
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    stream_id: str
    stream_name: str
    label: str
    confidence: float
    severity: Literal["nominal", "warning", "alert"]
    zone_name: str | None = None
    bbox: tuple[float, float, float, float]


class FrameAnalysisResponse(BaseModel):
    stream_id: str
    inference_ms: float
    engine: str
    detections: list[DetectionBox]
    events: list[DetectionEvent]
`,
  },
  {
    path: 'app/detector.py',
    language: 'python',
    summary: 'ONNX/YOLO vision detector with OpenCV HOG fallback and ROI polygon check',
    content: `import logging
import os
import time
import uuid
import cv2
import numpy as np

from app.models import DetectionBox, RoiZone

logger = logging.getLogger("sentinelvision.detector")


class VisionDetector:
    """Runs object detection via Ultralytics/ONNX if available, with OpenCV HOG fallback."""

    def __init__(self, model_path: str, default_confidence: float = 0.45) -> None:
        self.model_path = model_path
        self.default_confidence = default_confidence
        self.engine_name = "opencv-hog-pedestrian"
        self._yolo = None

        if os.path.exists(model_path):
            try:
                from ultralytics import YOLO  # type: ignore

                self._yolo = YOLO(model_path)
                self.engine_name = f"ultralytics:{os.path.basename(model_path)}"
                logger.info("Loaded model %s", self.engine_name)
            except Exception as exc:  # pragma: no cover
                logger.warning("Failed loading %s (%s); using HOG fallback", model_path, exc)

        self._hog = cv2.HOGDescriptor()
        self._hog.setSVMDetector(cv2.HOGDescriptor_getDefaultPeopleDetector())

    def detect(
        self,
        frame_bgr: np.ndarray,
        confidence_threshold: float | None = None,
        target_classes: list[str] | None = None,
        zones: list[RoiZone] | None = None,
    ) -> tuple[list[DetectionBox], float]:
        t0 = time.perf_counter()
        threshold = confidence_threshold if confidence_threshold is not None else self.default_confidence
        allowed = set(c.lower() for c in target_classes) if target_classes else None
        h, w = frame_bgr.shape[:2]
        detections: list[DetectionBox] = []

        if self._yolo is not None:
            results = self._yolo.predict(frame_bgr, conf=threshold, verbose=False)
            for res in results:
                names = res.names
                for box in res.boxes:
                    cls_id = int(box.cls[0].item())
                    label = str(names.get(cls_id, cls_id)).lower()
                    conf = float(box.conf[0].item())
                    if allowed and label not in allowed:
                        continue
                    x1, y1, x2, y2 = box.xyxy[0].tolist()
                    norm_bbox = (
                        max(0.0, min(1.0, y1 / h)),
                        max(0.0, min(1.0, x1 / w)),
                        max(0.0, min(1.0, y2 / h)),
                        max(0.0, min(1.0, x2 / w)),
                    )
                    detections.append(
                        DetectionBox(
                            id=f"det-{uuid.uuid4().hex[:8]}",
                            label=label,
                            confidence=round(conf, 4),
                            bbox=norm_bbox,
                            zone_violation=self._check_zones(norm_bbox, label, zones or []),
                        )
                    )
        else:
            # CPU-safe OpenCV HOG people detector fallback
            rects, weights = self._hog.detectMultiScale(
                frame_bgr, winStride=(8, 8), padding=(4, 4), scale=1.05
            )
            for (x, y, bw, bh), weight in zip(rects, weights):
                conf = float(min(0.99, max(0.0, weight)))
                if conf < threshold:
                    continue
                if allowed and "person" not in allowed:
                    continue
                norm_bbox = (
                    max(0.0, y / h),
                    max(0.0, x / w),
                    min(1.0, (y + bh) / h),
                    min(1.0, (x + bw) / w),
                )
                detections.append(
                    DetectionBox(
                        id=f"det-{uuid.uuid4().hex[:8]}",
                        label="person",
                        confidence=round(conf, 4),
                        bbox=norm_bbox,
                        zone_violation=self._check_zones(norm_bbox, "person", zones or []),
                    )
                )

        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return detections, elapsed_ms

    @staticmethod
    def _check_zones(
        bbox: tuple[float, float, float, float],
        label: str,
        zones: list[RoiZone],
    ) -> str | None:
        ymin, xmin, ymax, xmax = bbox
        cx = (xmin + xmax) / 2.0
        by = ymax  # Footpoint / ground contact point
        for zone in zones:
            if not zone.enabled:
                continue
            if zone.classes and label.lower() not in [c.lower() for c in zone.classes]:
                continue
            poly = np.array([[pt.x, pt.y] for pt in zone.points], dtype=np.float32)
            inside_center = cv2.pointPolygonTest(poly, (cx, (ymin + ymax) / 2.0), False)
            inside_base = cv2.pointPolygonTest(poly, (cx, by), False)
            if inside_center >= 0 or inside_base >= 0:
                return zone.name
        return None

    @staticmethod
    def annotate_frame(
        frame_bgr: np.ndarray,
        detections: list[DetectionBox],
        zones: list[RoiZone],
    ) -> np.ndarray:
        canvas = frame_bgr.copy()
        h, w = canvas.shape[:2]

        for zone in zones:
            if not zone.enabled:
                continue
            pts = np.array([[int(p.x * w), int(p.y * h)] for p in zone.points], dtype=np.int32)
            color = (38, 38, 220) if zone.severity == "alert" else (6, 119, 217)
            cv2.polylines(canvas, [pts], isClosed=True, color=color, thickness=2)

        for det in detections:
            ymin, xmin, ymax, xmax = det.bbox
            p1 = (int(xmin * w), int(ymin * h))
            p2 = (int(xmax * w), int(ymax * h))
            color = (38, 38, 220) if det.zone_violation else (233, 165, 14)
            cv2.rectangle(canvas, p1, p2, color, 2)
            tag = f"{det.label} {det.confidence:.2f}"
            if det.zone_violation:
                tag = f"{tag} [{det.zone_violation}]"
            cv2.putText(
                canvas,
                tag,
                (p1[0], max(18, p1[1] - 6)),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.5,
                color,
                1,
                cv2.LINE_AA,
            )
        return canvas
`,
  },
  {
    path: 'app/stream_manager.py',
    language: 'python',
    summary: 'Threaded RTSP/camera ingestion worker pool and MJPEG frame generator',
    content: `import asyncio
import logging
import threading
import time
import uuid
from datetime import datetime, timezone
from typing import AsyncGenerator

import cv2
import numpy as np

from app.detector import VisionDetector
from app.models import DetectionBox, DetectionEvent, RoiZone, StreamCreate, StreamOut

logger = logging.getLogger("sentinelvision.streams")


class StreamWorker:
    def __init__(
        self,
        stream: StreamOut,
        detector: VisionDetector,
        get_zones_cb,
        on_events_cb,
        reconnect_delay: float = 3.0,
    ) -> None:
        self.stream = stream
        self.detector = detector
        self.get_zones_cb = get_zones_cb
        self.on_events_cb = on_events_cb
        self.reconnect_delay = reconnect_delay

        self._stop_event = threading.Event()
        self._lock = threading.Lock()
        self._latest_jpeg: bytes | None = None
        self._latest_detections: list[DetectionBox] = []
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._stop_event.clear()
        self._thread = threading.Thread(target=self._run, name=f"sv-{self.stream.id}", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop_event.set()
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=2.0)

    def get_latest_jpeg(self) -> bytes | None:
        with self._lock:
            return self._latest_jpeg

    def _run(self) -> None:
        source: int | str = int(self.stream.rtsp_url) if self.stream.rtsp_url.isdigit() else self.stream.rtsp_url
        frame_interval = 1.0 / max(1, self.stream.fps)

        while not self._stop_event.is_set():
            if not self.stream.enabled:
                self.stream.status = "paused"
                time.sleep(0.5)
                continue

            cap = cv2.VideoCapture(source)
            if not cap.isOpened():
                self.stream.status = "error"
                logger.warning("Unable to open stream %s (%s)", self.stream.id, self.stream.rtsp_url)
                time.sleep(self.reconnect_delay)
                continue

            self.stream.status = "active"
            try:
                while not self._stop_event.is_set() and self.stream.enabled:
                    tick = time.perf_counter()
                    ok, frame = cap.read()
                    if not ok or frame is None:
                        break

                    zones = self.get_zones_cb(self.stream.id)
                    detections, _ = self.detector.detect(
                        frame,
                        confidence_threshold=self.stream.confidence_threshold,
                        target_classes=self.stream.target_classes,
                        zones=zones,
                    )
                    annotated = self.detector.annotate_frame(frame, detections, zones)
                    encoded_ok, buf = cv2.imencode(".jpg", annotated, [int(cv2.IMWRITE_JPEG_QUALITY), 82])

                    if encoded_ok:
                        with self._lock:
                            self._latest_jpeg = buf.tobytes()
                            self._latest_detections = detections
                        self.stream.last_frame_at = datetime.now(timezone.utc)

                    self._emit_events(detections, zones)

                    elapsed = time.perf_counter() - tick
                    if elapsed < frame_interval:
                        time.sleep(frame_interval - elapsed)
            finally:
                cap.release()

            time.sleep(self.reconnect_delay)

    def _emit_events(self, detections: list[DetectionBox], zones: list[RoiZone]) -> None:
        zone_map = {z.name: z for z in zones}
        events: list[DetectionEvent] = []
        for det in detections:
            if det.zone_violation:
                zone = zone_map.get(det.zone_violation)
                severity = zone.severity if zone else "alert"
                events.append(
                    DetectionEvent(
                        id=f"evt-{uuid.uuid4().hex[:8]}",
                        stream_id=self.stream.id,
                        stream_name=self.stream.name,
                        label=det.label,
                        confidence=det.confidence,
                        severity=severity,
                        zone_name=det.zone_violation,
                        bbox=det.bbox,
                    )
                )
        if events:
            self.on_events_cb(events)


class StreamManager:
    def __init__(self, detector: VisionDetector, reconnect_delay: float = 3.0) -> None:
        self.detector = detector
        self.reconnect_delay = reconnect_delay
        self.streams: dict[str, StreamOut] = {}
        self.zones: dict[str, RoiZone] = {}
        self.events: list[DetectionEvent] = []
        self._workers: dict[str, StreamWorker] = {}
        self._subscribers: set[asyncio.Queue[DetectionEvent]] = set()
        self._loop: asyncio.AbstractEventLoop | None = None

    def bind_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def add_stream(self, payload: StreamCreate) -> StreamOut:
        stream_id = f"cam-{uuid.uuid4().hex[:6]}"
        stream = StreamOut(id=stream_id, **payload.model_dump())
        self.streams[stream_id] = stream
        worker = StreamWorker(
            stream=stream,
            detector=self.detector,
            get_zones_cb=self.zones_for_stream,
            on_events_cb=self.record_events,
            reconnect_delay=self.reconnect_delay,
        )
        self._workers[stream_id] = worker
        worker.start()
        return stream

    def remove_stream(self, stream_id: str) -> bool:
        worker = self._workers.pop(stream_id, None)
        if worker:
            worker.stop()
        return self.streams.pop(stream_id, None) is not None

    def zones_for_stream(self, stream_id: str) -> list[RoiZone]:
        return [z for z in self.zones.values() if z.stream_id == stream_id]

    def record_events(self, new_events: list[DetectionEvent]) -> None:
        self.events = (new_events + self.events)[:500]
        if self._loop:
            for evt in new_events:
                for q in list(self._subscribers):
                    self._loop.call_soon_threadsafe(q.put_nowait, evt)

    def subscribe(self) -> asyncio.Queue[DetectionEvent]:
        q: asyncio.Queue[DetectionEvent] = asyncio.Queue(maxsize=100)
        self._subscribers.add(q)
        return q

    def unsubscribe(self, q: asyncio.Queue[DetectionEvent]) -> None:
        self._subscribers.discard(q)

    async def mjpeg_generator(self, stream_id: str) -> AsyncGenerator[bytes, None]:
        worker = self._workers.get(stream_id)
        if not worker:
            return
        while True:
            frame = worker.get_latest_jpeg()
            if frame is not None:
                yield (
                    b"--frame\\r\\n"
                    b"Content-Type: image/jpeg\\r\\n\\r\\n" + frame + b"\\r\\n"
                )
            await asyncio.sleep(0.06)

    def shutdown(self) -> None:
        for worker in self._workers.values():
            worker.stop()
`,
  },
  {
    path: 'app/main.py',
    language: 'python',
    summary: 'FastAPI routes for streams, MJPEG, frame inference, zones, and WebSockets',
    content: `import asyncio
import time
import uuid
from contextlib import asynccontextmanager

import cv2
import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

from app.config import get_settings
from app.detector import VisionDetector
from app.models import (
    DetectionEvent,
    FrameAnalysisResponse,
    RoiZone,
    RoiZoneCreate,
    StreamCreate,
    StreamOut,
)
from app.stream_manager import StreamManager

settings = get_settings()
detector = VisionDetector(settings.model_path, settings.confidence_threshold)
manager = StreamManager(detector=detector, reconnect_delay=settings.reconnect_delay_sec)
STARTED_AT = time.monotonic()


@asynccontextmanager
async def lifespan(_: FastAPI):
    manager.bind_loop(asyncio.get_running_loop())
    yield
    manager.shutdown()


app = FastAPI(
    title="SentinelVision Python Server",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/v1/health")
def health():
    return {
        "status": "healthy",
        "service": settings.app_name,
        "engine": detector.engine_name,
        "uptime_seconds": round(time.monotonic() - STARTED_AT, 1),
        "active_streams": sum(1 for s in manager.streams.values() if s.status == "active"),
        "total_streams": len(manager.streams),
        "total_zones": len(manager.zones),
    }


def build_nvr_rtsp_url(req: NvrImportRequest, channel: int) -> str:
    auth = f"{req.username}:{req.password}@" if req.username and req.password else (f"{req.username}@" if req.username else "")
    sub_code = 1 if req.subtype == "sub" else 0
    if req.vendor == "hikvision":
        return f"rtsp://{auth}{req.host}:{req.port}/Streaming/Channels/{channel}0{2 if req.subtype == 'sub' else 1}"
    if req.vendor == "dahua":
        return f"rtsp://{auth}{req.host}:{req.port}/cam/realmonitor?channel={channel}&subtype={sub_code}"
    if req.vendor == "uniview":
        return f"rtsp://{auth}{req.host}:{req.port}/unicast/c{channel}/s{sub_code}/live"
    if req.vendor == "axis":
        return f"rtsp://{auth}{req.host}:{req.port}/axis-media/media.amp?camera={channel}"
    if req.vendor == "reolink":
        return f"rtsp://{auth}{req.host}:{req.port}/h264Preview_{channel:02d}_{req.subtype}"
    if req.vendor == "onvif":
        return f"rtsp://{auth}{req.host}:{req.port}/onvif1"
    path = req.custom_path if req.custom_path.startswith("/") else f"/{req.custom_path}"
    return f"rtsp://{auth}{req.host}:{req.port}{path}"


@app.post("/api/v1/nvr/import", response_model=list[StreamOut], status_code=201)
def import_nvr_channels(payload: NvrImportRequest):
    created: list[StreamOut] = []
    for ch in range(payload.channel_start, max(payload.channel_start, payload.channel_end) + 1):
        rtsp_url = build_nvr_rtsp_url(payload, ch)
        stream = manager.add_stream(
            StreamCreate(
                name=f"{payload.vendor.upper()} CH {ch}",
                location=f"{payload.host} (CH {ch})",
                rtsp_url=rtsp_url,
                ai_modules=payload.ai_modules,
            )
        )
        created.append(stream)
    return created


@app.get("/api/v1/streams", response_model=list[StreamOut])
def list_streams():
    return list(manager.streams.values())


@app.post("/api/v1/streams", response_model=StreamOut, status_code=201)
def create_stream(payload: StreamCreate):
    return manager.add_stream(payload)


@app.delete("/api/v1/streams/{stream_id}")
def delete_stream(stream_id: str):
    if not manager.remove_stream(stream_id):
        raise HTTPException(status_code=404, detail="Stream not found")
    return {"deleted": stream_id}


@app.get("/api/v1/streams/{stream_id}/mjpeg")
async def stream_mjpeg(stream_id: str):
    if stream_id not in manager.streams:
        raise HTTPException(status_code=404, detail="Stream not found")
    return StreamingResponse(
        manager.mjpeg_generator(stream_id),
        media_type="multipart/x-mixed-replace; boundary=frame",
    )


@app.post("/api/v1/analyze", response_model=FrameAnalysisResponse)
async def analyze_frame(
    file: UploadFile = File(...),
    stream_id: str = Form(default="ad-hoc-frame"),
    confidence_threshold: float = Form(default=0.45),
):
    raw = await file.read()
    arr = np.frombuffer(raw, dtype=np.uint8)
    frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if frame is None:
        raise HTTPException(status_code=400, detail="Invalid image payload")

    zones = manager.zones_for_stream(stream_id)
    detections, inference_ms = detector.detect(
        frame,
        confidence_threshold=confidence_threshold,
        zones=zones,
    )

    logged: list[DetectionEvent] = []
    for det in detections:
        evt = DetectionEvent(
            id=f"evt-{uuid.uuid4().hex[:8]}",
            stream_id=stream_id,
            stream_name=manager.streams[stream_id].name if stream_id in manager.streams else stream_id,
            label=det.label,
            confidence=det.confidence,
            severity="alert" if det.zone_violation else "nominal",
            zone_name=det.zone_violation,
            bbox=det.bbox,
        )
        logged.append(evt)
    if logged:
        manager.record_events(logged)

    return FrameAnalysisResponse(
        stream_id=stream_id,
        inference_ms=inference_ms,
        engine=detector.engine_name,
        detections=detections,
        events=logged,
    )


@app.get("/api/v1/zones", response_model=list[RoiZone])
def list_zones(stream_id: str | None = None):
    if stream_id:
        return manager.zones_for_stream(stream_id)
    return list(manager.zones.values())


@app.post("/api/v1/zones", response_model=RoiZone, status_code=201)
def create_zone(payload: RoiZoneCreate):
    zone_id = f"zone-{uuid.uuid4().hex[:6]}"
    zone = RoiZone(id=zone_id, **payload.model_dump())
    manager.zones[zone_id] = zone
    return zone


@app.delete("/api/v1/zones/{zone_id}")
def delete_zone(zone_id: str):
    if manager.zones.pop(zone_id, None) is None:
        raise HTTPException(status_code=404, detail="Zone not found")
    return {"deleted": zone_id}


@app.get("/api/v1/events", response_model=list[DetectionEvent])
def list_events(limit: int = 100):
    return manager.events[:limit]


@app.websocket("/ws/events")
async def events_websocket(websocket: WebSocket):
    await websocket.accept()
    queue = manager.subscribe()
    try:
        while True:
            event = await queue.get()
            await websocket.send_json(event.model_dump(mode="json"))
    except WebSocketDisconnect:
        manager.unsubscribe(queue)


@app.websocket("/ws/mobile/{stream_id}")
async def mobile_camera_uplink(websocket: WebSocket, stream_id: str):
    """Accepts live base64 JPEG frames from a linked mobile phone browser camera."""
    import base64
    await websocket.accept()
    try:
        while True:
            payload = await websocket.receive_json()
            b64 = payload.get("imageBase64", "")
            if "," in b64:
                b64 = b64.split(",", 1)[1]
            if not b64:
                continue
            raw = base64.b64decode(b64)
            arr = np.frombuffer(raw, dtype=np.uint8)
            frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
            if frame is None:
                continue
            zones = manager.zones_for_stream(stream_id)
            detections, inference_ms = detector.detect(frame, zones=zones)
            await websocket.send_json({
                "type": "detections",
                "stream_id": stream_id,
                "inference_ms": inference_ms,
                "detections": [d.model_dump(mode="json") for d in detections],
            })
    except WebSocketDisconnect:
        pass
`,
  },
  {
    path: 'tests/test_api.py',
    language: 'python',
    summary: 'Pytest suite covering health check, ROI polygon validation, and frame analysis',
    content: `import cv2
import numpy as np
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_endpoint():
    res = client.get("/api/v1/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "healthy"
    assert body["service"] == "sentinelvision-python-server"


def test_zone_lifecycle():
    create = client.post(
        "/api/v1/zones",
        json={
            "stream_id": "cam-01",
            "name": "Loading Dock Perimeter",
            "severity": "alert",
            "points": [
                {"x": 0.1, "y": 0.2},
                {"x": 0.8, "y": 0.2},
                {"x": 0.8, "y": 0.9},
                {"x": 0.1, "y": 0.9},
            ],
            "classes": ["person"],
        },
    )
    assert create.status_code == 201
    zone_id = create.json()["id"]

    listed = client.get("/api/v1/zones", params={"stream_id": "cam-01"})
    assert listed.status_code == 200
    assert any(z["id"] == zone_id for z in listed.json())

    deleted = client.delete(f"/api/v1/zones/{zone_id}")
    assert deleted.status_code == 200


def test_analyze_frame_endpoint():
    img = np.zeros((240, 320, 3), dtype=np.uint8)
    ok, encoded = cv2.imencode(".jpg", img)
    assert ok

    res = client.post(
        "/api/v1/analyze",
        files={"file": ("frame.jpg", encoded.tobytes(), "image/jpeg")},
        data={"stream_id": "cam-test", "confidence_threshold": "0.5"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["stream_id"] == "cam-test"
    assert isinstance(body["detections"], list)
`,
  },
  {
    path: 'app/edge_relay.py',
    language: 'python',
    summary: 'LAN-to-Cloud RTSP worker with built-in 127.0.0.1:8765 Browser Bridge, live preview & HTTPS relay',
    content: `"""
SentinelVision LAN Edge Relay Worker
Reads local LAN RTSP / NVR camera streams (192.168.x.x, 10.x.x.x) using OpenCV
and serves frames via:
  1) Local Browser Bridge (http://127.0.0.1:8765) for cloud previews behind browser auth
  2) Direct HTTPS POST to /api/v1/edge/frame/{stream_id} when --cloud-url is directly reachable

Quick run (only OpenCV is required — no heavy PyTorch install needed):
  pip install opencv-python-headless
  python -m app.edge_relay --stream-id "nvr-hik-ch1" --rtsp "rtsp://admin:PASSWORD@192.168.1.108:554/Streaming/Channels/102"
"""
import argparse
import base64
import hashlib
import json
import os
import re
import socket
import sys
import threading
import time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlparse

# Force reliable TCP transport for Hikvision/Dahua/ONVIF RTSP streams
os.environ.setdefault("OPENCV_FFMPEG_CAPTURE_OPTIONS", "rtsp_transport;tcp")

try:
    import cv2
except ImportError:
    print("[edge-relay] ERROR: OpenCV (cv2) is not installed.")
    print("[edge-relay] Install the lightweight dependency and re-run:")
    print("    pip install opencv-python-headless")
    sys.exit(1)

try:
    import httpx
except ImportError:
    httpx = None


def mask_rtsp(url: str) -> str:
    return re.sub(r"(rtsp://[^:/@]+):([^@]+)@", r"\\1:••••••@", url, flags=re.IGNORECASE)


class BridgeState:
    def __init__(self, stream_id: str, rtsp_masked: str):
        self.lock = threading.Lock()
        self.stream_id = stream_id
        self.rtsp_masked = rtsp_masked
        self.connected = False
        self.image_base64: str | None = None
        self.width = 0
        self.height = 0
        self.fps_actual = 0.0
        self.frames_captured = 0
        self.seq = 0
        self.ts = 0.0
        self.error: str | None = (
            "Replace YOUR_PASSWORD in --rtsp with your actual NVR password."
            if ":YOUR_PASSWORD@" in rtsp_masked.upper()
            else None
        )


def _rtsp_command_local(host: str, port: int, req_text: str, timeout_sec: float):
    t0 = time.perf_counter()
    with socket.create_connection((host, port), timeout=timeout_sec) as sock:
        sock.settimeout(timeout_sec)
        sock.sendall(req_text.encode("utf-8"))
        buf = b""
        while b"\\r\\n\\r\\n" not in buf and len(buf) < 65536:
            chunk = sock.recv(4096)
            if not chunk:
                break
            buf += chunk
    text = buf.decode("utf-8", errors="replace")
    header_part, _, body_part = text.partition("\\r\\n\\r\\n")
    lines = header_part.split("\\r\\n")
    m = re.match(r"^RTSP/\\d\\.\\d\\s+(\\d{3})\\s*(.*)$", lines[0] if lines else "", re.IGNORECASE)
    if not m:
        raise ValueError(f"Non-RTSP response: {(lines[0] if lines else '')[:80]}")
    headers = {}
    for line in lines[1:]:
        if ":" in line:
            k, v = line.split(":", 1)
            headers[k.strip().lower()] = v.strip()
    return {
        "status": int(m.group(1)),
        "status_text": m.group(2).strip(),
        "headers": headers,
        "body": body_part,
        "latency_ms": round((time.perf_counter() - t0) * 1000),
    }


def diagnose_rtsp_local(raw_url: str, timeout_ms: int = 2500) -> dict:
    started = time.perf_counter()
    checked_at = datetime.now(timezone.utc).isoformat()
    steps = []
    timeout_sec = max(0.8, min(5.0, (timeout_ms or 2500) / 1000.0))

    if "\\r" in raw_url or "\\n" in raw_url:
        return {
            "checkedAt": checked_at,
            "probeOrigin": "local-bridge",
            "maskedUrl": "",
            "host": "",
            "port": 554,
            "isPrivateLan": False,
            "reachable": False,
            "verdict": "invalid_url",
            "summary": "RTSP URL contains invalid newline characters.",
            "remediation": "Verify the RTSP URL syntax.",
            "totalLatencyMs": 0,
            "steps": [{"name": "URL & Syntax", "status": "fail", "detail": "Invalid characters in URL"}],
        }

    parsed = urlparse(raw_url.strip())
    if parsed.scheme not in ("rtsp", "rtsps") or not parsed.hostname:
        return {
            "checkedAt": checked_at,
            "probeOrigin": "local-bridge",
            "maskedUrl": mask_rtsp(raw_url.strip()),
            "host": parsed.hostname or "",
            "port": 554,
            "isPrivateLan": False,
            "reachable": False,
            "verdict": "invalid_url",
            "summary": "Malformed RTSP URL. Expected rtsp://host:554/path",
            "remediation": "Verify scheme (rtsp://) and camera IP address.",
            "totalLatencyMs": round((time.perf_counter() - started) * 1000),
            "steps": [{"name": "URL & Syntax", "status": "fail", "detail": "Invalid RTSP URL"}],
        }

    host = parsed.hostname
    port = parsed.port or 554
    username = unquote(parsed.username or "")
    password = unquote(parsed.password or "")
    masked = mask_rtsp(raw_url.strip())
    path_q = parsed.path or "/"
    if parsed.query:
        path_q += f"?{parsed.query}"
    clean_uri = f"rtsp://{host}:{port}{path_q}"
    is_lan = bool(re.match(r"^(10\\.|192\\.168\\.|172\\.(1[6-9]|2\\d|3[01])\\.)", host)) or host.endswith(".local")

    steps.append({"name": "URL & Syntax", "status": "pass", "detail": f"Parsed {host}:{port}{path_q}"})
    steps.append({"name": "Network Scope", "status": "pass", "detail": f"Probing directly from LAN PC ({host}:{port})"})

    t_dns = time.perf_counter()
    try:
        resolved_ip = socket.gethostbyname(host)
        steps.append({"name": "DNS Resolution", "status": "pass", "latencyMs": round((time.perf_counter() - t_dns) * 1000), "detail": f"Resolved to {resolved_ip}"})
    except Exception as exc:
        steps.append({"name": "DNS Resolution", "status": "fail", "detail": str(exc)})
        return {
            "checkedAt": checked_at,
            "probeOrigin": "local-bridge",
            "maskedUrl": masked,
            "host": host,
            "port": port,
            "isPrivateLan": is_lan,
            "reachable": False,
            "verdict": "dns_error",
            "summary": f"DNS resolution failed for {host}: {exc}",
            "remediation": "Enter the numeric LAN IP of the NVR/camera.",
            "totalLatencyMs": round((time.perf_counter() - started) * 1000),
            "steps": steps,
        }

    t_tcp = time.perf_counter()
    try:
        with socket.create_connection((resolved_ip, port), timeout=timeout_sec):
            tcp_ms = round((time.perf_counter() - t_tcp) * 1000)
        steps.append({"name": "TCP Handshake", "status": "pass", "latencyMs": tcp_ms, "detail": f"TCP port {port} open ({tcp_ms}ms)"})
    except socket.timeout:
        tcp_ms = round((time.perf_counter() - t_tcp) * 1000)
        steps.append({"name": "TCP Handshake", "status": "fail", "latencyMs": tcp_ms, "detail": f"Timed out after {tcp_ms}ms"})
        return {
            "checkedAt": checked_at,
            "probeOrigin": "local-bridge",
            "maskedUrl": masked,
            "host": host,
            "port": port,
            "isPrivateLan": is_lan,
            "reachable": False,
            "verdict": "timeout",
            "summary": f"LAN TCP timeout after {tcp_ms}ms reaching {host}:{port}.",
            "remediation": "Verify camera/NVR power, LAN subnet connectivity, and TCP port 554.",
            "totalLatencyMs": round((time.perf_counter() - started) * 1000),
            "steps": steps,
        }
    except ConnectionRefusedError:
        steps.append({"name": "TCP Handshake", "status": "fail", "detail": f"Connection refused on port {port}"})
        return {
            "checkedAt": checked_at,
            "probeOrigin": "local-bridge",
            "maskedUrl": masked,
            "host": host,
            "port": port,
            "isPrivateLan": is_lan,
            "reachable": False,
            "verdict": "refused",
            "summary": f"Connection refused on {host}:{port} (RTSP service disabled or wrong port).",
            "remediation": f"Enable RTSP on the NVR/camera and verify port {port}.",
            "totalLatencyMs": round((time.perf_counter() - started) * 1000),
            "steps": steps,
        }
    except Exception as exc:
        steps.append({"name": "TCP Handshake", "status": "fail", "detail": str(exc)})
        return {
            "checkedAt": checked_at,
            "probeOrigin": "local-bridge",
            "maskedUrl": masked,
            "host": host,
            "port": port,
            "isPrivateLan": is_lan,
            "reachable": False,
            "verdict": "timeout",
            "summary": f"TCP error probing {host}:{port}: {exc}",
            "remediation": "Verify local network connection and camera IP.",
            "totalLatencyMs": round((time.perf_counter() - started) * 1000),
            "steps": steps,
        }

    try:
        opt_req = f"OPTIONS {clean_uri} RTSP/1.0\\r\\nCSeq: 1\\r\\nUser-Agent: SentinelVision-Diag/1.0\\r\\n\\r\\n"
        opt_res = _rtsp_command_local(resolved_ip, port, opt_req, timeout_sec)
        steps.append({"name": "RTSP OPTIONS", "status": "pass", "latencyMs": opt_res["latency_ms"], "detail": f"RTSP {opt_res['status']} {opt_res['status_text']}"})
    except Exception as exc:
        steps.append({"name": "RTSP OPTIONS", "status": "fail", "detail": str(exc)})
        return {
            "checkedAt": checked_at,
            "probeOrigin": "local-bridge",
            "maskedUrl": masked,
            "host": host,
            "port": port,
            "isPrivateLan": is_lan,
            "reachable": True,
            "verdict": "protocol_error",
            "summary": f"Port {port} open on LAN, but RTSP OPTIONS failed: {exc}",
            "remediation": "Confirm port maps to RTSP rather than HTTP web UI.",
            "totalLatencyMs": round((time.perf_counter() - started) * 1000),
            "steps": steps,
        }

    try:
        auth_hdr = ""
        auth_scheme = "None"
        if username or password:
            tok = base64.b64encode(f"{username}:{password}".encode("utf-8")).decode("ascii")
            auth_hdr = f"Authorization: Basic {tok}\\r\\n"
            auth_scheme = "Basic"
        desc_req = f"DESCRIBE {clean_uri} RTSP/1.0\\r\\nCSeq: 2\\r\\nAccept: application/sdp\\r\\nUser-Agent: SentinelVision-Diag/1.0\\r\\n{auth_hdr}\\r\\n"
        desc_res = _rtsp_command_local(resolved_ip, port, desc_req, timeout_sec)

        www_auth = desc_res["headers"].get("www-authenticate", "")
        if desc_res["status"] == 401 and "digest" in www_auth.lower():
            auth_scheme = "Digest"
            if username or password:
                params = {k.lower(): (v1 or v2) for k, v1, v2 in re.findall(r'(\\w+)=(?:"([^"]*)"|([^,\\s]+))', www_auth)}
                realm = params.get("realm", "")
                nonce = params.get("nonce", "")
                qop_list = [q.strip() for q in params.get("qop", "").split(",") if q.strip()]
                qop = "auth" if "auth" in qop_list else ""
                ha1 = hashlib.md5(f"{username}:{realm}:{password}".encode("utf-8")).hexdigest()
                ha2 = hashlib.md5(f"DESCRIBE:{clean_uri}".encode("utf-8")).hexdigest()
                nc = "00000001"
                cnonce = hashlib.md5(str(time.time()).encode("utf-8")).hexdigest()[:16]
                resp_hash = hashlib.md5(
                    (f"{ha1}:{nonce}:{nc}:{cnonce}:{qop}:{ha2}" if qop else f"{ha1}:{nonce}:{ha2}").encode("utf-8")
                ).hexdigest()
                d_parts = [
                    f'username="{username}"',
                    f'realm="{realm}"',
                    f'nonce="{nonce}"',
                    f'uri="{clean_uri}"',
                    f'response="{resp_hash}"',
                ]
                if qop:
                    d_parts.extend([f"qop={qop}", f"nc={nc}", f'cnonce="{cnonce}"'])
                if "opaque" in params:
                    d_parts.append(f'opaque="{params["opaque"]}"')
                d_hdr = "Digest " + ", ".join(d_parts)
                desc_req2 = f"DESCRIBE {clean_uri} RTSP/1.0\\r\\nCSeq: 3\\r\\nAccept: application/sdp\\r\\nUser-Agent: SentinelVision-Diag/1.0\\r\\nAuthorization: {d_hdr}\\r\\n\\r\\n"
                desc_res = _rtsp_command_local(resolved_ip, port, desc_req2, timeout_sec)

        st_code = desc_res["status"]
        if st_code == 200:
            cm = re.search(r"a=rtpmap:\\d+\\s+([A-Za-z0-9_-]+)/\\d+", desc_res["body"], re.IGNORECASE)
            codec = cm.group(1).upper() if cm else None
            steps.append({"name": "RTSP DESCRIBE & Auth", "status": "pass", "latencyMs": desc_res["latency_ms"], "detail": f"RTSP 200 OK ({auth_scheme} auth)"})
            return {
                "checkedAt": checked_at,
                "probeOrigin": "local-bridge",
                "maskedUrl": masked,
                "host": host,
                "port": port,
                "isPrivateLan": is_lan,
                "reachable": True,
                "verdict": "healthy",
                "rtspStatusCode": 200,
                "authScheme": auth_scheme,
                "sdpCodec": codec,
                "summary": f"LAN RTSP stream verified (200 OK{f' · {codec}' if codec else ''}).",
                "remediation": "Credentials and RTSP path verified directly on your local network.",
                "totalLatencyMs": round((time.perf_counter() - started) * 1000),
                "steps": steps,
            }
        if st_code in (401, 403):
            steps.append({"name": "RTSP DESCRIBE & Auth", "status": "fail", "latencyMs": desc_res["latency_ms"], "detail": f"RTSP {st_code} {desc_res['status_text']} ({auth_scheme} auth rejected)"})
            return {
                "checkedAt": checked_at,
                "probeOrigin": "local-bridge",
                "maskedUrl": masked,
                "host": host,
                "port": port,
                "isPrivateLan": is_lan,
                "reachable": True,
                "verdict": "auth_failed",
                "rtspStatusCode": st_code,
                "authScheme": auth_scheme,
                "summary": f"Authentication failed on LAN camera (RTSP {st_code} {desc_res['status_text']}).",
                "remediation": "Verify NVR username & password (replace YOUR_PASSWORD if still present).",
                "totalLatencyMs": round((time.perf_counter() - started) * 1000),
                "steps": steps,
            }
        verdict = "not_found" if st_code in (404, 454) else "protocol_error"
        steps.append({"name": "RTSP DESCRIBE & Auth", "status": "fail", "latencyMs": desc_res["latency_ms"], "detail": f"RTSP {st_code} {desc_res['status_text']}"})
        return {
            "checkedAt": checked_at,
            "probeOrigin": "local-bridge",
            "maskedUrl": masked,
            "host": host,
            "port": port,
            "isPrivateLan": is_lan,
            "reachable": True,
            "verdict": verdict,
            "rtspStatusCode": st_code,
            "authScheme": auth_scheme,
            "summary": f"LAN camera responded RTSP {st_code} {desc_res['status_text']}.",
            "remediation": "Check channel number or main/sub stream path.",
            "totalLatencyMs": round((time.perf_counter() - started) * 1000),
            "steps": steps,
        }
    except Exception as exc:
        steps.append({"name": "RTSP DESCRIBE & Auth", "status": "fail", "detail": str(exc)})
        return {
            "checkedAt": checked_at,
            "probeOrigin": "local-bridge",
            "maskedUrl": masked,
            "host": host,
            "port": port,
            "isPrivateLan": is_lan,
            "reachable": True,
            "verdict": "timeout" if "timed out" in str(exc).lower() else "protocol_error",
            "summary": f"RTSP DESCRIBE failed: {exc}",
            "remediation": "Check camera RTSP stream status.",
            "totalLatencyMs": round((time.perf_counter() - started) * 1000),
            "steps": steps,
        }


def start_local_bridge(state: BridgeState, port: int) -> ThreadingHTTPServer:
    class BridgeHandler(BaseHTTPRequestHandler):
        def _send_cors_headers(self):
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "*")
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Cache-Control", "no-store")

        def do_OPTIONS(self):
            self.send_response(204)
            self._send_cors_headers()
            self.end_headers()

        def do_POST(self):
            path = self.path.split("?")[0]
            if path != "/diagnose":
                self.send_response(404)
                self._send_cors_headers()
                self.end_headers()
                return
            length = min(65536, int(self.headers.get("Content-Length", "0") or 0))
            raw_body = self.rfile.read(length) if length > 0 else b"{}"
            try:
                data = json.loads(raw_body.decode("utf-8"))
            except Exception:
                data = {}
            rtsp_target = str(data.get("rtspUrl") or "").strip()
            timeout_ms = int(data.get("timeoutMs") or 2500)
            result = diagnose_rtsp_local(rtsp_target, timeout_ms)
            body = json.dumps(result).encode("utf-8")
            self.send_response(200)
            self._send_cors_headers()
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            path = self.path.split("?")[0]
            if path == "/":
                html = f"""<!doctype html>
<html><head><meta charset="utf-8"><title>SentinelVision Local Bridge ({state.stream_id})</title>
<style>body{{background:#0b0f17;color:#e2e8f0;font-family:system-ui,sans-serif;padding:24px;max-width:960px;margin:auto}}
img{{width:100%;max-height:540px;object-fit:contain;background:#000;border:1px solid #1e293b;border-radius:8px}}
code{{background:#111827;padding:2px 6px;border-radius:4px}}</style></head>
<body>
<h2>SentinelVision Local RTSP Bridge · <code>{state.stream_id}</code></h2>
<p id="st">Connecting to {state.rtsp_masked}...</p>
<img id="cam" alt="Waiting for RTSP frame..." />
<script>
async function tick(){{
  try{{
    const r = await fetch('/frame', {{cache:'no-store'}});
    const d = await r.json();
    document.getElementById('st').textContent = d.error ? ('Error: ' + d.error)
      : d.connected ? ('LIVE ' + d.width + 'x' + d.height + ' · ' + d.fpsActual + ' FPS · Frames: ' + d.seq)
      : 'Connecting to RTSP...';
    if(d.imageBase64) document.getElementById('cam').src = d.imageBase64;
  }}catch(e){{}}
  setTimeout(tick, 250);
}}
tick();
</script></body></html>""".encode("utf-8")
                self.send_response(200)
                self._send_cors_headers()
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(html)))
                self.end_headers()
                self.wfile.write(html)
                return

            with state.lock:
                if path == "/status":
                    payload = {
                        "ok": True,
                        "streamId": state.stream_id,
                        "connected": state.connected,
                        "fpsActual": state.fps_actual,
                        "width": state.width,
                        "height": state.height,
                        "framesCaptured": state.frames_captured,
                        "seq": state.seq,
                        "rtspMasked": state.rtsp_masked,
                        "error": state.error,
                    }
                elif path == "/frame" or path.startswith("/frame/"):
                    payload = {
                        "ok": state.image_base64 is not None,
                        "streamId": state.stream_id,
                        "connected": state.connected,
                        "imageBase64": state.image_base64,
                        "width": state.width,
                        "height": state.height,
                        "fpsActual": state.fps_actual,
                        "seq": state.seq,
                        "ts": state.ts,
                        "error": state.error,
                    }
                else:
                    self.send_response(404)
                    self._send_cors_headers()
                    self.end_headers()
                    return

            body = json.dumps(payload).encode("utf-8")
            self.send_response(200)
            self._send_cors_headers()
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, format, *args):
            return  # Suppress per-frame HTTP access log noise

    server = ThreadingHTTPServer(("127.0.0.1", port), BridgeHandler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server


def run_relay(
    cloud_url: str,
    edge_token: str,
    stream_id: str,
    rtsp_url: str,
    fps: float = 4.0,
    bridge_port: int = 8765,
    cookie: str | None = None,
) -> None:
    masked = mask_rtsp(rtsp_url)
    state = BridgeState(stream_id=stream_id, rtsp_masked=masked)

    if ":YOUR_PASSWORD@" in rtsp_url.upper():
        print("[edge-relay] WARNING: --rtsp still contains YOUR_PASSWORD. Replace it with your NVR password!")
        with state.lock:
            state.error = "Replace YOUR_PASSWORD in --rtsp with your actual NVR password."

    start_local_bridge(state, bridge_port)
    print(f"[edge-relay] Local Browser Bridge ready at http://127.0.0.1:{bridge_port}/")
    print(f"[edge-relay] Tip: Open http://127.0.0.1:{bridge_port}/ in Chrome to verify RTSP video locally.")
    print(f"[edge-relay] Source RTSP: {masked} -> Stream ID: {stream_id}")

    endpoint = f"{cloud_url.rstrip('/')}/api/v1/edge/frame/{stream_id}" if cloud_url else ""
    interval = 1.0 / max(0.5, fps)
    headers = {"x-edge-token": edge_token, "Content-Type": "application/json"}
    if cookie:
        headers["Cookie"] = cookie

    cloud_push_enabled = bool(endpoint and httpx is not None)
    if endpoint and httpx is None:
        print("[edge-relay] Running in Local Browser Bridge mode (open SentinelVision in a new Chrome tab to sync).")

    client = httpx.Client(timeout=8.0, follow_redirects=False) if cloud_push_enabled else None
    timestamps: list[float] = []

    try:
        while True:
            cap = cv2.VideoCapture(rtsp_url, cv2.CAP_FFMPEG)
            if not cap.isOpened():
                msg = f"Unable to open RTSP stream ({masked}); verify IP, port 554, username & password. Retrying in 3s..."
                print(f"[edge-relay] {msg}")
                with state.lock:
                    state.connected = False
                    state.error = msg
                time.sleep(3.0)
                continue

            print(f"[edge-relay] RTSP stream connected! Capturing frames...")
            with state.lock:
                state.connected = True
                state.error = None

            try:
                while True:
                    t0 = time.perf_counter()
                    ok, frame = cap.read()
                    if not ok or frame is None:
                        with state.lock:
                            state.connected = False
                            state.error = "RTSP stream interrupted; reconnecting..."
                        break

                    h, w = frame.shape[:2]
                    if w > 960:
                        scale = 960.0 / w
                        frame = cv2.resize(frame, (960, max(1, int(h * scale))))
                        h, w = frame.shape[:2]

                    encoded_ok, buf = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), 75])
                    if encoded_ok:
                        b64 = "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode("ascii")
                        now = time.time()
                        timestamps.append(now)
                        timestamps = [t for t in timestamps if now - t <= 2.5]
                        fps_now = round(len(timestamps) / 2.5, 1)

                        with state.lock:
                            state.connected = True
                            state.image_base64 = b64
                            state.width = w
                            state.height = h
                            state.fps_actual = fps_now
                            state.frames_captured += 1
                            state.seq += 1
                            state.ts = now
                            state.error = None
                            seq_count = state.frames_captured

                        if seq_count == 1 or seq_count % 25 == 0:
                            print(f"[edge-relay] LIVE {w}x{h} @ {fps_now} FPS (frames={seq_count})")

                        if cloud_push_enabled and client is not None:
                            try:
                                resp = client.post(
                                    endpoint,
                                    headers=headers,
                                    json={"imageBase64": b64, "width": w, "height": h},
                                )
                                if resp.status_code in (301, 302, 303, 307, 308, 401):
                                    print(
                                        f"[edge-relay] Cloud URL uses browser session auth (HTTP {resp.status_code}). "
                                        f"Open SentinelVision in a new top-level browser tab on this PC so "
                                        f"the Local Browser Bridge (http://127.0.0.1:{bridge_port}) syncs live video."
                                    )
                                    cloud_push_enabled = False
                                elif resp.status_code >= 400:
                                    print(f"[edge-relay] Cloud upload notice ({resp.status_code}): {resp.text[:160]}")
                            except Exception as exc:
                                print(f"[edge-relay] Cloud upload warning: {exc}")

                    elapsed = time.perf_counter() - t0
                    if elapsed < interval:
                        time.sleep(interval - elapsed)
            finally:
                cap.release()
            time.sleep(2.0)
    finally:
        if client is not None:
            client.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="SentinelVision LAN-to-Cloud RTSP Edge Relay")
    parser.add_argument("--cloud-url", default="", help="Cloud SentinelVision URL (optional when using Local Browser Bridge)")
    parser.add_argument("--edge-token", default="", help="Edge Relay token from NVR & Cameras tab")
    parser.add_argument("--stream-id", required=True, help="Target stream ID in SentinelVision")
    parser.add_argument("--rtsp", required=True, help="Local LAN RTSP URL (e.g. rtsp://user:pass@192.168.1.108:554/...)")
    parser.add_argument("--fps", type=float, default=4.0, help="Target relay FPS")
    parser.add_argument("--bridge-port", type=int, default=8765, help="Local Browser Bridge port on 127.0.0.1")
    parser.add_argument("--cookie", default="", help="Optional session cookie header for direct authenticated push")
    args = parser.parse_args()
    run_relay(
        cloud_url=args.cloud_url,
        edge_token=args.edge_token,
        stream_id=args.stream_id,
        rtsp_url=args.rtsp,
        fps=args.fps,
        bridge_port=args.bridge_port,
        cookie=args.cookie or None,
    )
`,
  },
];

"""MQTT pub/sub bus with automatic in-process fallback when Mosquitto is absent."""

from __future__ import annotations

import json
import logging
import socket
from collections import deque
from typing import Any, Callable

import paho.mqtt.client as mqtt

from src.config import SETTINGS

logger = logging.getLogger(__name__)


def _topic_matches(pattern: str, topic: str) -> bool:
    """Match an MQTT subscription pattern (+ and # wildcards) against a topic."""
    pat_parts = pattern.split("/")
    top_parts = topic.split("/")
    for i, pat in enumerate(pat_parts):
        if pat == "#":
            return True
        if i >= len(top_parts):
            return False
        if pat != "+" and pat != top_parts[i]:
            return False
    return len(pat_parts) == len(top_parts)


class TelemetryBus:
    """Publishes IEC-104 JSON frames over MQTT or an in-process topic broker."""

    def __init__(
        self,
        host: str = SETTINGS.mqtt_host,
        port: int = SETTINGS.mqtt_port,
        topic_prefix: str = SETTINGS.mqtt_topic_prefix,
        enable_mqtt_probe: bool = True,
        buffer_size: int = 240,
    ):
        self.host = host
        self.port = port
        self.topic_prefix = topic_prefix
        self.mode: str = "in-process-fallback"
        self._client: mqtt.Client | None = None
        self._subscribers: list[tuple[str, Callable[[str, dict[str, Any]], None]]] = []
        self._recent_frames: deque[dict[str, Any]] = deque(maxlen=buffer_size)
        self.published_count: int = 0

        if enable_mqtt_probe:
            self._try_connect_mqtt()

    def _try_connect_mqtt(self) -> None:
        """Fast TCP probe (350 ms) before attaching paho-mqtt so startup never blocks."""
        try:
            with socket.create_connection((self.host, self.port), timeout=0.35):
                pass
        except OSError:
            self.mode = "in-process-fallback"
            return

        try:
            client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="moldova-scada-twin")
            client.on_message = self._on_mqtt_message
            client.connect(self.host, self.port, keepalive=30)
            client.loop_start()
            self._client = client
            self.mode = "mqtt-broker"
            logger.info("Connected to MQTT broker at %s:%s", self.host, self.port)
        except Exception as exc:
            logger.warning("MQTT connection failed (%s); using in-process fallback", exc)
            self._client = None
            self.mode = "in-process-fallback"

    def _on_mqtt_message(self, _client: mqtt.Client, _userdata: Any, msg: mqtt.MQTTMessage) -> None:
        try:
            payload = json.loads(msg.payload.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            logger.warning("Malformed MQTT payload on %s: %s", msg.topic, exc)
            return
        for pattern, cb in self._subscribers:
            if _topic_matches(pattern, msg.topic):
                cb(msg.topic, payload)

    def subscribe(self, topic_pattern: str, callback: Callable[[str, dict[str, Any]], None]) -> None:
        self._subscribers.append((topic_pattern, callback))
        if self._client is not None:
            self._client.subscribe(topic_pattern)

    def publish(self, subtopic: str, payload: dict[str, Any], ui_tag: str | None = None) -> None:
        """Publish a frame. `ui_tag` is a ground-truth label (e.g. FDI_TAMPERED) shown only
        in the dashboard's local frame buffer; it never goes on the wire or to subscribers,
        so no detector (ours or an external one on the broker) can read the answer key."""
        topic = f"{self.topic_prefix}/{subtopic}".replace("//", "/")
        ui_payload = {**payload, "wire_tag": ui_tag} if ui_tag else payload
        envelope = {"topic": topic, "payload": ui_payload}
        self._recent_frames.append(envelope)
        self.published_count += 1

        if self._client is not None:
            try:
                self._client.publish(topic, json.dumps(payload), qos=0)
            except Exception as exc:
                logger.warning("MQTT publish failed on %s: %s", topic, exc)

        # Always dispatch locally in-process as well so synchronous simulation ticks receive frames deterministically
        for pattern, cb in self._subscribers:
            if _topic_matches(pattern, topic):
                cb(topic, payload)

    def recent_frames(self, limit: int = 60) -> list[dict[str, Any]]:
        items = list(self._recent_frames)
        return items[-limit:]

    def close(self) -> None:
        if self._client is not None:
            try:
                self._client.loop_stop()
                self._client.disconnect()
            except Exception:
                pass
            self._client = None

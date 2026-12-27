#!/usr/bin/env bash
# Wait for asynchronous Android services, then fail closed unless offline setup succeeds.
set -euo pipefail

for attempt in $(seq 1 24); do
  echo "Preparing offline emulator (attempt $attempt/24)"
  if timeout 8 adb shell cmd connectivity airplane-mode enable &&
     timeout 8 adb shell svc wifi disable &&
     timeout 8 adb shell svc data disable &&
     [[ "$(timeout 8 adb shell settings get global airplane_mode_on | tr -d '\r')" == 1 ]] &&
     [[ "$(timeout 8 adb shell settings get global wifi_on | tr -d '\r')" == 0 ]]; then
    echo "Offline emulator configuration confirmed (airplane mode on, Wi-Fi off, mobile data disable succeeded)"
    exit 0
  fi
  sleep 5
done
echo "::error::Android network services did not become ready or offline configuration could not be confirmed"
timeout 10 adb shell service list || true
exit 1

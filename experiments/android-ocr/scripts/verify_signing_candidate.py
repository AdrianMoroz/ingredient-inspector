"""Fail-closed metadata and archive verification before permanent APK signing."""
import argparse
import hashlib
import json
import re
import stat
import zipfile
from pathlib import Path

CANDIDATE_NAME = "android-ocr-arm64-unsigned-candidate"
LAB_PATH = ".github/workflows/android-ocr-lab.yml"
VULKAN_PATH = ".github/workflows/android-glm-vulkan-vision.yml"
VULKAN_NAME = "android-glm-vulkan-arm64-unsigned-experiment"
CANDIDATE_TYPES = {
    "cpu": (LAB_PATH, CANDIDATE_NAME, "ingredient-ocr-lab"),
    "vulkan": (VULKAN_PATH, VULKAN_NAME, "ingredient-ocr-lab-vulkan"),
}
CI_PATH = ".github/workflows/ci.yml"
FULL_PATH = ".github/workflows/android-ocr-full-benchmark.yml"
UPSTREAM = "3c13a6e30951f860e91391cc898ed1407daa3c73"
FLAVORS = ("offline", "benchmark")
APKS = tuple(f"ingredient-ocr-lab-{flavor}-arm64-unsigned.apk" for flavor in FLAVORS)
META = ("BUILD-INFO.txt", "SHA256SUMS", "manifest-offline.txt", "manifest-benchmark.txt",
        "runtime-inventory.json", "osv-runtime.json")
MAX_ARCHIVE = 512 * 1024 * 1024
MAX_APK = 256 * 1024 * 1024
MAX_META = 2 * 1024 * 1024


def require(condition, message):
    if not condition:
        raise ValueError(message)


def candidate_spec(candidate_type):
    require(candidate_type in CANDIDATE_TYPES, "Invalid candidate type")
    path, artifact_name, prefix = CANDIDATE_TYPES[candidate_type]
    return path, artifact_name, tuple(f"{prefix}-{flavor}-arm64-unsigned.apk" for flavor in FLAVORS)


def matching_run(run, repo, sha, path, events):
    return (
        run.get("path") == path
        and run.get("head_branch") == "main"
        and run.get("head_sha") == sha
        and run.get("event") in events
        and (run.get("repository") or {}).get("full_name") == repo
        and (run.get("head_repository") or {}).get("full_name") == repo
        and run.get("status") == "completed"
        and run.get("conclusion") == "success"
    )


def select_candidate(run, artifacts, ci, full, repo, sha, run_id, candidate_type="cpu"):
    workflow_path, artifact_name, _ = candidate_spec(candidate_type)
    require(re.fullmatch(r"[a-f0-9]{40}", sha), "Invalid source SHA")
    require(isinstance(run_id, int) and run_id > 0, "Invalid source run ID")
    require(run.get("id") == run_id and matching_run(run, repo, sha, workflow_path, {"workflow_dispatch"}),
            "Unsigned candidate run is not a successful manual main build for this exact commit")
    require(any(matching_run(item, repo, sha, CI_PATH, {"push", "workflow_dispatch"})
                for item in ci.get("workflow_runs", [])),
            "No successful website CI run on main for this exact commit")
    require(any(matching_run(item, repo, sha, FULL_PATH, {"workflow_dispatch"})
                for item in full.get("workflow_runs", [])),
            "No successful manually dispatched full OCR benchmark for this exact main commit")
    listed = artifacts.get("artifacts", [])
    require(artifacts.get("total_count") == len(listed), "Incomplete artifact listing")
    matching = [item for item in listed if item.get("name") == artifact_name]
    require(len(matching) == 1, "Expected exactly one unsigned candidate artifact")
    item = matching[0]
    source = item.get("workflow_run") or {}
    repo_id = (run.get("repository") or {}).get("id")
    require(isinstance(repo_id, int) and source.get("repository_id") == repo_id
            and source.get("head_repository_id") == repo_id and source.get("id") == run_id
            and source.get("head_branch") == "main" and source.get("head_sha") == sha,
            "Artifact does not belong to the selected source run")
    require(item.get("expired") is False, "Unsigned candidate artifact expired")
    require(isinstance(item.get("id"), int) and item["id"] > 0, "Invalid artifact ID")
    require(isinstance(item.get("size_in_bytes"), int) and 0 < item["size_in_bytes"] <= MAX_ARCHIVE,
            "Artifact exceeds permitted size")
    digest = item.get("digest")
    require(isinstance(digest, str) and re.fullmatch(r"sha256:[a-f0-9]{64}", digest),
            "Missing artifact SHA-256 digest")
    return item["id"], digest[7:]


def file_digest(path):
    with open(path, "rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def verify_archive(path, digest, sha, run_id, candidate_type="cpu"):
    _, _, apks = candidate_spec(candidate_type)
    require(path.stat().st_size <= MAX_ARCHIVE, "Downloaded archive exceeds size limit")
    require(re.fullmatch(r"[a-f0-9]{64}", digest) and file_digest(path) == digest,
            "Downloaded archive SHA-256 mismatch")
    with zipfile.ZipFile(path) as archive:
        infos = archive.infolist()
        require(len(infos) == len(apks) + len(META) and set(i.filename for i in infos) == set(apks + META),
                "Unexpected, missing or duplicate archive entries")
        for entry in infos:
            maximum = MAX_APK if entry.filename in apks else MAX_META
            require(not entry.is_dir() and not stat.S_ISLNK(entry.external_attr >> 16)
                    and not entry.flag_bits & 1 and 0 < entry.file_size <= maximum,
                    "Invalid or oversized archive entry")
        build = archive.read("BUILD-INFO.txt").decode("utf-8").splitlines()
        require(build == [f"Source commit: {sha}", f"Upstream llama.cpp: {UPSTREAM}",
                          f"Workflow run: {run_id}"], "Candidate build metadata mismatch")
        expected = {}
        for line in archive.read("SHA256SUMS").decode("ascii").splitlines():
            match = re.fullmatch(r"([a-f0-9]{64})  \./([a-z0-9-]+\.apk)", line)
            require(match and match[2] in apks and match[2] not in expected, "Invalid checksum manifest")
            expected[match[2]] = match[1]
        require(set(expected) == set(apks), "Incomplete checksum manifest")
        for apk in apks:
            with archive.open(apk) as stream:
                require(hashlib.file_digest(stream, "sha256").hexdigest() == expected[apk],
                        "Unsigned APK SHA-256 mismatch")
    return tuple(expected[apk] for apk in apks)


def main():
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="command", required=True)
    metadata = sub.add_parser("metadata")
    for option in ("run", "artifacts", "ci", "full"):
        metadata.add_argument(f"--{option}", type=Path, required=True)
    metadata.add_argument("--repo", required=True)
    archive = sub.add_parser("archive")
    archive.add_argument("--zip", type=Path, required=True)
    archive.add_argument("--digest", required=True)
    for command in (metadata, archive):
        command.add_argument("--candidate-type", choices=tuple(CANDIDATE_TYPES), default="cpu")
        command.add_argument("--sha", required=True)
        command.add_argument("--run-id", type=int, required=True)
    args = parser.parse_args()
    if args.command == "metadata":
        values = [json.loads(getattr(args, name).read_text()) for name in ("run", "artifacts", "ci", "full")]
        print(*select_candidate(*values, args.repo, args.sha, args.run_id, args.candidate_type))
    else:
        print(*verify_archive(args.zip, args.digest, args.sha, args.run_id, args.candidate_type))


if __name__ == "__main__":
    main()

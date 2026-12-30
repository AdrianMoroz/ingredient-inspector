import copy
import hashlib
import importlib.util
import pathlib
import tempfile
import unittest
import zipfile

script = pathlib.Path(__file__).resolve().parents[1] / "scripts/verify_signing_candidate.py"
spec = importlib.util.spec_from_file_location("candidate", script)
candidate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(candidate)

REPO = "AdrianMoroz/ingredient-inspector"
SHA = "a" * 40
RUN = 123456


def run(path, event):
    return dict(id=RUN, path=path, head_branch="main", head_sha=SHA, event=event,
                repository={"full_name": REPO, "id": 42}, head_repository={"full_name": REPO, "id": 42},
                status="completed", conclusion="success")


def metadata(candidate_type="cpu"):
    path, artifact_name, _ = candidate.candidate_spec(candidate_type)
    artifact = dict(name=artifact_name, id=22, expired=False,
                    size_in_bytes=1000, digest="sha256:" + "f" * 64,
                    workflow_run=dict(id=RUN, repository_id=42, head_repository_id=42,
                                      head_branch="main", head_sha=SHA))
    return (run(path, "workflow_dispatch"), {"total_count": 1, "artifacts": [artifact]},
            {"workflow_runs": [run(candidate.CI_PATH, "push")]},
            {"workflow_runs": [run(candidate.FULL_PATH, "workflow_dispatch")]})


class SigningCandidateTest(unittest.TestCase):
    def validate(self, values, candidate_type="cpu"):
        return candidate.select_candidate(*values, REPO, SHA, RUN, candidate_type)

    def test_metadata_accepts_exact_reviewed_run(self):
        self.assertEqual(self.validate(metadata()), (22, "f" * 64))

    def test_vulkan_candidate_exact_manual_main_only(self):
        self.assertEqual(self.validate(metadata("vulkan"), "vulkan"), (22, "f" * 64))
        for candidate_type, other in (("cpu", "vulkan"), ("vulkan", "cpu")):
            with self.subTest(candidate_type=candidate_type):
                with self.assertRaises(ValueError):
                    self.validate(metadata(other), candidate_type)
                values = metadata(candidate_type)
                values[1]["artifacts"][0]["name"] = candidate.candidate_spec(other)[1]
                with self.assertRaises(ValueError):
                    self.validate(values, candidate_type)
        with self.assertRaises(ValueError):
            self.validate(metadata(), "arbitrary")

    def test_vulkan_rejects_pr_stale_source_or_missing_independent_checks(self):
        for key, value in (("event", "pull_request"), ("head_branch", "experiment"),
                           ("head_sha", "b" * 40), ("conclusion", "failure")):
            with self.subTest(key=key):
                values = metadata("vulkan")
                values[0][key] = value
                with self.assertRaises(ValueError):
                    self.validate(values, "vulkan")
        for index in (2, 3):
            values = metadata("vulkan")
            values[index]["workflow_runs"] = []
            with self.assertRaises(ValueError):
                self.validate(values, "vulkan")

    def test_rejects_wrong_run_and_missing_checks(self):
        for key, value in [("id", 1), ("path", "other.yml"), ("head_sha", "b"*40),
                           ("head_branch", "other"), ("event", "pull_request"),
                           ("conclusion", "failure"), ("head_repository", {"full_name":"another/repo"})]:
            with self.subTest(key=key):
                values = metadata()
                values[0][key] = value
                with self.assertRaises(ValueError):
                    self.validate(values)
        for index in (2, 3):
            values = metadata()
            values[index]["workflow_runs"] = []
            with self.assertRaises(ValueError):
                self.validate(values)

    def test_rejects_ambiguous_or_expired_artifact(self):
        for key, value in [("expired", True), ("digest", None), ("size_in_bytes", 0), ("workflow_run", {})]:
            values = metadata()
            values[1]["artifacts"][0][key] = value
            with self.assertRaises(ValueError):
                self.validate(values)
        values = metadata()
        values[1]["artifacts"].append(copy.deepcopy(values[1]["artifacts"][0]))
        values[1]["total_count"] = 2
        with self.assertRaises(ValueError):
            self.validate(values)

    def archive(self, path, mutate=lambda items: None, candidate_type="cpu"):
        _, _, names = candidate.candidate_spec(candidate_type)
        apks = {name: name.encode() for name in names}
        hashes = {name: hashlib.sha256(data).hexdigest() for name, data in apks.items()}
        items = {name: b"metadata" for name in candidate.META}
        items.update(apks)
        items["SHA256SUMS"] = "".join(f"{digest}  ./{name}\n" for name, digest in hashes.items()).encode()
        items["BUILD-INFO.txt"] = f"Source commit: {SHA}\nUpstream llama.cpp: {candidate.UPSTREAM}\nWorkflow run: {RUN}\n".encode()
        mutate(items)
        with zipfile.ZipFile(path, "w") as archive:
            for name, data in items.items():
                archive.writestr(name, data)
        return tuple(hashes[name] for name in names)

    def test_vulkan_archive_does_not_accept_cpu_or_mixed_apks(self):
        with tempfile.TemporaryDirectory() as directory:
            path = pathlib.Path(directory) / "artifact.zip"
            hashes = self.archive(path, candidate_type="vulkan")
            digest = candidate.file_digest(path)
            self.assertEqual(candidate.verify_archive(path, digest, SHA, RUN, "vulkan"), hashes)
            with self.assertRaises(ValueError):
                candidate.verify_archive(path, digest, SHA, RUN, "cpu")
            self.archive(path)
            with self.assertRaises(ValueError):
                candidate.verify_archive(path, candidate.file_digest(path), SHA, RUN, "vulkan")
            _, _, names = candidate.candidate_spec("vulkan")
            for mutation in (
                lambda items: items.update({candidate.APKS[0]: items.pop(names[0])}),
                lambda items: items.update({names[0]: b"modified"}),
                lambda items: items.update({"SHA256SUMS": items["SHA256SUMS"].replace(names[0].encode(), candidate.APKS[0].encode())}),
                lambda items: items.update({"../key.p12": b"unexpected"}),
            ):
                self.archive(path, mutation, candidate_type="vulkan")
                with self.assertRaises(ValueError):
                    candidate.verify_archive(path, candidate.file_digest(path), SHA, RUN, "vulkan")

    def test_archive_hashes_and_exact_file_allowlist(self):
        with tempfile.TemporaryDirectory() as directory:
            path = pathlib.Path(directory) / "artifact.zip"
            hashes = self.archive(path)
            self.assertEqual(candidate.verify_archive(path, candidate.file_digest(path), SHA, RUN), hashes)
            with self.assertRaises(ValueError):
                candidate.verify_archive(path, "0"*64, SHA, RUN)
            for mutation in (
                lambda items: items.update({"../key.p12": b"unexpected"}),
                lambda items: items.update({candidate.APKS[0]: b"modified"}),
                lambda items: items.update({"BUILD-INFO.txt": b"wrong commit"}),
                lambda items: items.update({"SHA256SUMS": b"wrong checksums"}),
            ):
                self.archive(path, mutation)
                with self.assertRaises(ValueError):
                    candidate.verify_archive(path, candidate.file_digest(path), SHA, RUN)


if __name__ == "__main__":
    unittest.main()

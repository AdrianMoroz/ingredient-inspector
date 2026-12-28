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


def metadata():
    artifact = dict(name=candidate.CANDIDATE_NAME, id=22, expired=False,
                    size_in_bytes=1000, digest="sha256:" + "f" * 64,
                    workflow_run=dict(id=RUN, repository_id=42, head_repository_id=42,
                                      head_branch="main", head_sha=SHA))
    return (run(candidate.LAB_PATH, "workflow_dispatch"), {"total_count": 1, "artifacts": [artifact]},
            {"workflow_runs": [run(candidate.CI_PATH, "push")]},
            {"workflow_runs": [run(candidate.FULL_PATH, "workflow_dispatch")]})


class SigningCandidateTest(unittest.TestCase):
    def validate(self, values):
        return candidate.select_candidate(*values, REPO, SHA, RUN)

    def test_metadata_accepts_exact_reviewed_run(self):
        self.assertEqual(self.validate(metadata()), (22, "f" * 64))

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

    def archive(self, path, mutate=lambda items: None):
        apks = {name: name.encode() for name in candidate.APKS}
        hashes = {name: hashlib.sha256(data).hexdigest() for name, data in apks.items()}
        items = {name: b"metadata" for name in candidate.META}
        items.update(apks)
        items["SHA256SUMS"] = "".join(f"{digest}  ./{name}\n" for name, digest in hashes.items()).encode()
        items["BUILD-INFO.txt"] = f"Source commit: {SHA}\nUpstream llama.cpp: {candidate.UPSTREAM}\nWorkflow run: {RUN}\n".encode()
        mutate(items)
        with zipfile.ZipFile(path, "w") as archive:
            for name, data in items.items():
                archive.writestr(name, data)
        return tuple(hashes[name] for name in candidate.APKS)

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

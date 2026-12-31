from fastapi.testclient import TestClient

from ml.service.main import app

client = TestClient(app)


def test_health_endpoint():
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert isinstance(body["models"], list)


def test_ambiguity_scorer():
    res = client.post("/ambiguity", json={"text": "Build a modern, simple website ASAP."})
    assert res.status_code == 200
    body = res.json()
    assert body["ambiguityScore"] > 0.5
    assert "modern" in body["vagueTerms"]
    assert "asap" in body["vagueTerms"]


def test_classify_nfr():
    res = client.post(
        "/classify-nfr",
        json={"text": "Only coordinators may view personal volunteer attendance reports."},
    )
    assert res.status_code == 200
    body = res.json()
    assert any(t in body["tags"] for t in ["security", "privacy"])


def test_match_decisions():
    res = client.post(
        "/match-decisions",
        json={
            "query": "Replace the Friday file upload with a live connection.",
            "candidates": [
                {"id": "d1", "text": "Staff upload a CSV every Friday."},
                {"id": "d2", "text": "No online payments."},
            ],
        },
    )
    assert res.status_code == 200
    matches = res.json()["matches"]
    assert matches[0]["id"] == "d1"

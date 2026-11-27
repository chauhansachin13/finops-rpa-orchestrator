from fastapi.testclient import TestClient

from app.main import app


def test_health_and_simulate_and_process_endpoints() -> None:
    with TestClient(app) as client:
        health_resp = client.get("/health")
        assert health_resp.status_code == 200
        health_data = health_resp.json()
        assert health_data["status"] == "UP"
        assert health_data["model_loaded"] is True

        sim_resp = client.post(
            "/rpa/simulate-feed",
            json={"count": 8, "source_system": "TEST_GATEWAY", "seed": 42},
        )
        assert sim_resp.status_code == 200
        sim_data = sim_resp.json()
        assert len(sim_data["items"]) == 8

        proc_resp = client.post(
            "/rpa/process-batch",
            json={
                "batch_code": sim_data["batch_code"],
                "idempotency_key": "idem-api-test-1",
                "source_system": "TEST_GATEWAY",
                "items": sim_data["items"],
            },
        )
        assert proc_resp.status_code == 200
        proc_data = proc_resp.json()
        assert proc_data["summary"]["total_items"] == 8
        assert len(proc_data["pipeline_steps"]) == 6

        classify_resp = client.post(
            "/rpa/classify-exception",
            json={"item": sim_data["items"][0]},
        )
        assert classify_resp.status_code == 200
        assert "predicted_category" in classify_resp.json()

        metrics_resp = client.get("/rpa/metrics")
        assert metrics_resp.status_code == 200
        assert metrics_resp.json()["runtime"]["batches_processed"] >= 1

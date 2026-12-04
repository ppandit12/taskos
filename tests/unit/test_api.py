from fastapi.testclient import TestClient

from backend.core.database import Candidate, Run, Task, db


def _client():
    from backend.api.main import app
    return TestClient(app)


def test_health_and_repositories():
    with _client() as c:
        assert c.get("/api/health").json()["status"] == "ok"
        repos = {r["name"]: r for r in c.get("/api/repositories").json()}
        assert set(repos) == {"click", "zod", "jsoncpp"} and repos["click"]["adapter"] is True


def test_create_run_validates_repository():
    with _client() as c:
        r = c.post("/api/runs", json={"repository": "django"})
        assert r.status_code in (400, 422)
        r = c.post("/api/runs", json={"repository": "click", "n_tasks": 99})
        assert r.status_code == 422


def test_run_detail_and_tasks_shape():
    with db() as s:
        s.add(Run(id="run_x", repository="click", ref="8.5.1", settings={"n_tasks": 5}, completed_stages={"prepare": "t"},
                  status="interrupted", stage="build"))
        s.flush()
        s.add(Candidate(id="c1", run_id="run_x", title="Idea", category="completion", data={}, filter_verdict="selected"))
        s.flush()
        s.add(Task(id="t1", run_id="run_x", candidate_id="c1", slot=1, title="Idea", state="VALIDATING"))
    with _client() as c:
        d = c.get("/api/runs/run_x").json()
        assert d["stage_label"] == "Building & checking tasks"
        assert d["tasks"][0]["label"] == "Checking" and d["candidate_counts"] == {"selected": 1}
        assert c.get("/api/runs/run_x/tasks").status_code == 200
        assert c.get("/api/runs/nope").status_code == 404
        assert c.get("/api/runs/run_x/export").status_code == 404
        hist = c.get("/api/runs/run_x/events/history").json()
        assert isinstance(hist, list)


def test_task_log_path_is_confined():
    with db() as s:
        s.add(Run(id="run_y", repository="click", ref="8.5.1", settings={}, completed_stages={}))
        s.flush()
        s.add(Candidate(id="c2", run_id="run_y", title="x", data={}))
        s.flush()
        s.add(Task(id="t2", run_id="run_y", candidate_id="c2", slot=1, title="x"))
    with _client() as c:
        assert c.get("/api/tasks/t2/log", params={"path": "C:/Windows/win.ini"}).status_code == 403

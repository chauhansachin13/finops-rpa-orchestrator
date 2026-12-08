from pathlib import Path

from pydantic_settings import BaseSettings


def _resolve_root() -> Path:
    here = Path(__file__).resolve()
    for candidate in (here.parents[1], here.parents[2], Path("/")):
        if (candidate / "data" / "policies").exists():
            return candidate
    return here.parents[2]


ROOT_DIR = _resolve_root()


class WorkerSettings(BaseSettings):
    worker_node: str = "rpa-worker-py-01"
    port: int = 8103
    db_host: str = "localhost"
    db_port: int = 5432
    db_name: str = "finops_rpa"
    db_user: str = "sachinchauhan"
    db_password: str = ""
    db_sslmode: str = ""
    worker_api_key: str = ""
    anthropic_model: str = "claude-opus-4-1-20250805"
    anthropic_thinking_budget: int = 2048
    llm_provider: str = "auto"
    project_root: Path = ROOT_DIR
    policies_dir: Path = ROOT_DIR / "data" / "policies"
    artifacts_dir: Path = ROOT_DIR / "artifacts"
    model_path: Path = ROOT_DIR / "artifacts" / "models" / "exception_triage_model.joblib"
    benchmark_path: Path = ROOT_DIR / "artifacts" / "rpa_benchmark.json"
    rag_eval_path: Path = ROOT_DIR / "artifacts" / "agent_rag_eval.json"
    mlops_drift_path: Path = ROOT_DIR / "artifacts" / "mlops_drift_report.json"
    sql_benchmark_path: Path = ROOT_DIR / "artifacts" / "sql_tuning_benchmarks.json"
    manual_minutes_per_item: float = 6.5

    model_config = {"env_prefix": "FINOPS_", "extra": "ignore"}

    @property
    def postgres_dsn(self) -> str:
        base = (
            f"postgresql://{self.db_user}:{self.db_password}@{self.db_host}:{self.db_port}/{self.db_name}"
            if self.db_password
            else f"postgresql://{self.db_user}@{self.db_host}:{self.db_port}/{self.db_name}"
        )
        if self.db_sslmode:
            return f"{base}?sslmode={self.db_sslmode}"
        return base


settings = WorkerSettings()

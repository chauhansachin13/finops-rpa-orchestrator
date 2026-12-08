from pathlib import Path

from pydantic_settings import BaseSettings


class WorkerSettings(BaseSettings):
    worker_node: str = "rpa-worker-py-01"
    port: int = 8103
    db_host: str = "localhost"
    db_port: int = 5432
    db_name: str = "finops_rpa"
    db_user: str = "sachinchauhan"
    db_password: str = ""
    project_root: Path = Path(__file__).resolve().parents[2]
    policies_dir: Path = Path(__file__).resolve().parents[2] / "data" / "policies"
    artifacts_dir: Path = Path(__file__).resolve().parents[2] / "artifacts"
    model_path: Path = Path(__file__).resolve().parents[2] / "artifacts" / "models" / "exception_triage_model.joblib"
    benchmark_path: Path = Path(__file__).resolve().parents[2] / "artifacts" / "rpa_benchmark.json"
    rag_eval_path: Path = Path(__file__).resolve().parents[2] / "artifacts" / "agent_rag_eval.json"
    mlops_drift_path: Path = Path(__file__).resolve().parents[2] / "artifacts" / "mlops_drift_report.json"
    sql_benchmark_path: Path = Path(__file__).resolve().parents[2] / "artifacts" / "sql_tuning_benchmarks.json"
    manual_minutes_per_item: float = 6.5

    model_config = {"env_prefix": "FINOPS_", "extra": "ignore"}

    @property
    def postgres_dsn(self) -> str:
        if self.db_password:
            return f"postgresql://{self.db_user}:{self.db_password}@{self.db_host}:{self.db_port}/{self.db_name}"
        return f"postgresql://{self.db_user}@{self.db_host}:{self.db_port}/{self.db_name}"


settings = WorkerSettings()

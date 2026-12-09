import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { apiClient } from "./api/client";

vi.mock("./api/client", () => ({
  apiClient: {
    setRole: vi.fn(),
    getRole: vi.fn(() => "OPS_CHECKER"),
    getRoiAnalytics: vi.fn(),
    listBatches: vi.fn(),
    listExceptions: vi.fn(),
    listLedger: vi.fn(),
    listAudit: vi.fn(),
    getSqlBenchmarks: vi.fn(),
    getMlopsDrift: vi.fn(),
    getRagEval: vi.fn(),
    explainSql: vi.fn(),
    runSqlBenchmarks: vi.fn(),
    runMlopsDrift: vi.fn(),
    runRagEval: vi.fn(),
  },
}));

const mockedClient = vi.mocked(apiClient);

describe("FinOps RPA Workbench UI", () => {
  beforeEach(() => {
    mockedClient.getRoiAnalytics.mockResolvedValue({
      totalBatches: 3,
      totalFeedItems: 20,
      totalAutoMatched: 8,
      totalAutoResolved: 2,
      totalStpItems: 10,
      totalHitlRequired: 9,
      totalDlqItems: 1,
      stpRatePct: 50.0,
      estimatedHoursSaved: 1.08,
      slaCompliancePct: 58.3,
      slaBreachedOpenCount: 5,
      avgBotDurationMs: 114,
      categoryBreakdown: { FEE_VARIANCE: 2 },
      circuitBreaker: {
        state: "CLOSED",
        consecutiveFailures: 0,
        failureThreshold: 3,
        openedAt: null,
        cooldownRemainingMs: 0,
      },
    });
    mockedClient.listBatches.mockResolvedValue([]);
    mockedClient.listExceptions.mockResolvedValue([
      {
        id: 7,
        caseCode: "EXC-2026-0005",
        batchId: 2,
        batchCode: "BATCH-2026-0002",
        severity: "HIGH",
        predictedCategory: "DUPLICATE_ENTRY",
        mlConfidence: 0.962,
        ruleMatched: "RULE_DUPLICATE_INVOICE_REF",
        amountDeltaUsd: 48500,
        bpsVariance: 10000,
        dateLagHours: 1,
        resolutionMode: "HITL_REQUIRED",
        slaBreached: true,
        slaDeadline: "2026-12-08T10:00:00Z",
        minutesToSla: -15,
        slaRiskTier: "BREACHED",
        resolutionNotes: "Duplicate invoice",
        resolvedBy: null,
        resolvedAt: null,
        version: 0,
        createdAt: "2026-12-08T09:00:00Z",
        feedItem: {
          id: 9,
          batchId: 2,
          feedRef: "FEED-AP-9104",
          expectedLedgerRef: "LDG-2026-0004",
          accountId: "AP-CORP-900",
          counterparty: "Bloomberg Finance L.P.",
          rail: "ERP_AP_INVOICE",
          currency: "USD",
          amount: 48500,
          fxRateToUsd: 1,
          usdEquivalent: 48500,
          feedTimestamp: "2026-12-08T09:00:00Z",
          discrepancyProfile: "DUPLICATE_ENTRY",
          processingStatus: "EXCEPTION_OPEN",
          createdAt: "2026-12-08T09:00:00Z",
        },
        ledgerEntry: null,
      },
    ]);
    mockedClient.listLedger.mockResolvedValue([
      {
        id: 1,
        ledgerRef: "LDG-2026-0001",
        accountId: "CUST-US-EQ-101",
        counterparty: "State Street Bank & Trust",
        rail: "SWIFT_MT940",
        instrumentOrInvoice: "US912828ZT04",
        currency: "USD",
        amount: 1250000,
        usdEquivalent: 1250000,
        valueDate: "2026-12-08T08:00:00Z",
        settlementStatus: "SETTLED",
        createdAt: "2026-12-08T08:00:00Z",
      },
    ]);
    mockedClient.listAudit.mockResolvedValue([]);
    mockedClient.getSqlBenchmarks.mockResolvedValue({
      generated_at: "2026-12-08T17:36:18Z",
      benchmark_rows: 120000,
      brin_vs_btree_savings_pct: 99.1,
      btree_ts_size_kb: 2656,
      brin_ts_size_kb: 24,
      queries: [
        {
          query_id: "Q2",
          title: "Account Settlement Lookup",
          strategy: "Covering INCLUDE Index Only Scan",
          index_name: "idx_bench_acct_cov",
          index_size_kb: 6944,
          before_ms: 0.811,
          after_ms: 0.013,
          speedup_x: 62.38,
          before_plan: "Seq Scan",
          after_plan: "Index Only Scan",
          before_buffers: 317,
          after_buffers: 4,
          heap_fetches: 0,
        },
      ],
    });
    mockedClient.getMlopsDrift.mockResolvedValue({
      generated_at: "2026-12-08T17:36:17Z",
      pytorch_autoencoder: {
        architecture: "Linear(13->24->6->24->13) + LayerNorm + SiLU",
        epochs: 18,
        train_ms: 54.85,
        final_train_mse: 0.72,
        roc_auc: 0.9997,
        pr_auc: 0.9998,
      },
      drift_monitor: {
        psi_threshold: 0.2,
        max_psi: 7.2372,
        features_drifted: 3,
        retrain_triggered: true,
        top_features: [],
      },
      champion_challenger_gate: {
        champion_baseline_accuracy: 0.9892,
        champion_drifted_accuracy: 0.945,
        challenger_drifted_accuracy: 0.9906,
        accuracy_delta: 0.0456,
        promoted: true,
      },
    });
    mockedClient.getRagEval.mockResolvedValue({
      generated_at: "2026-12-08T17:36:17Z",
      policy_chunk_count: 8,
      golden_query_count: 8,
      recall_at_3: 1,
      mrr_at_3: 1,
      required_term_coverage: 1,
      avg_retrieval_ms: 0.436,
      red_team_total: 5,
      red_team_blocked: 5,
      adversarial_block_rate: 1,
    });
  });

  it("renders simple upload landing, switches RBAC role, filters Review Queue, and explores Engineering Lab", async () => {
    render(<App />);
    await waitFor(() => expect(screen.getByText(/Drop your bank statement CSV here/i)).toBeInTheDocument());
    expect(screen.getByText("EXC-2026-0005")).toBeInTheDocument();

    const roleSelect = screen.getByLabelText("FinOps RBAC Role");
    fireEvent.change(roleSelect, { target: { value: "OPS_ANALYST" } });
    expect(mockedClient.setRole).toHaveBeenCalledWith("OPS_ANALYST");

    fireEvent.click(screen.getByRole("button", { name: /Review Queue/i }));
    expect(screen.getByText("EXC-2026-0005")).toBeInTheDocument();

    const searchInput = screen.getByLabelText("Search exceptions");
    fireEvent.change(searchInput, { target: { value: "nonexistent-cp" } });
    expect(screen.getByText(/No exception cases match/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Engineering Lab/i }));
    await waitFor(() => expect(screen.getByText("50.00%")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: /Core SQL Ledger/i }));
    expect(screen.getByText("LDG-2026-0001")).toBeInTheDocument();
    const ledgerSearch = screen.getByLabelText("Search company ledger");
    fireEvent.change(ledgerSearch, { target: { value: "no-match" } });
    expect(screen.queryByText("LDG-2026-0001")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /SQL Tuning Lab/i }));
    expect(screen.getByText(/BRIN Savings: 99.1%/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /AI & MLOps Guardrails/i }));
    expect(screen.getByText(/CHALLENGER PROMOTED/i)).toBeInTheDocument();
  });
});

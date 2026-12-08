package com.finops.rpa.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name = "agent_investigations")
public class AgentInvestigation {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "exception_case_id", nullable = false)
    private Long exceptionCaseId;

    @Column(name = "case_code", nullable = false, length = 64)
    private String caseCode;

    @Column(name = "root_cause_summary", nullable = false, columnDefinition = "TEXT")
    private String rootCauseSummary;

    @Column(name = "recommended_action", nullable = false, length = 48)
    private String recommendedAction;

    @Column(name = "requires_checker_approval", nullable = false)
    private boolean requiresCheckerApproval;

    @Column(name = "faithfulness_score", nullable = false, precision = 5, scale = 4)
    private BigDecimal faithfulnessScore = BigDecimal.ONE;

    @Column(name = "cited_policies", nullable = false, columnDefinition = "TEXT")
    private String citedPolicies;

    @Column(name = "agent_trace_json", nullable = false, columnDefinition = "TEXT")
    private String agentTraceJson;

    @Column(name = "guardrail_checks_json", nullable = false, columnDefinition = "TEXT")
    private String guardrailChecksJson;

    @Column(name = "llm_mode", nullable = false, length = 40)
    private String llmMode = "offline-deterministic";

    @Column(name = "requested_by", nullable = false, length = 64)
    private String requestedBy = "ops-workbench";

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @PrePersist
    void onCreate() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
    }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Long getExceptionCaseId() { return exceptionCaseId; }
    public void setExceptionCaseId(Long exceptionCaseId) { this.exceptionCaseId = exceptionCaseId; }
    public String getCaseCode() { return caseCode; }
    public void setCaseCode(String caseCode) { this.caseCode = caseCode; }
    public String getRootCauseSummary() { return rootCauseSummary; }
    public void setRootCauseSummary(String rootCauseSummary) { this.rootCauseSummary = rootCauseSummary; }
    public String getRecommendedAction() { return recommendedAction; }
    public void setRecommendedAction(String recommendedAction) { this.recommendedAction = recommendedAction; }
    public boolean isRequiresCheckerApproval() { return requiresCheckerApproval; }
    public void setRequiresCheckerApproval(boolean requiresCheckerApproval) { this.requiresCheckerApproval = requiresCheckerApproval; }
    public BigDecimal getFaithfulnessScore() { return faithfulnessScore; }
    public void setFaithfulnessScore(BigDecimal faithfulnessScore) { this.faithfulnessScore = faithfulnessScore; }
    public String getCitedPolicies() { return citedPolicies; }
    public void setCitedPolicies(String citedPolicies) { this.citedPolicies = citedPolicies; }
    public String getAgentTraceJson() { return agentTraceJson; }
    public void setAgentTraceJson(String agentTraceJson) { this.agentTraceJson = agentTraceJson; }
    public String getGuardrailChecksJson() { return guardrailChecksJson; }
    public void setGuardrailChecksJson(String guardrailChecksJson) { this.guardrailChecksJson = guardrailChecksJson; }
    public String getLlmMode() { return llmMode; }
    public void setLlmMode(String llmMode) { this.llmMode = llmMode; }
    public String getRequestedBy() { return requestedBy; }
    public void setRequestedBy(String requestedBy) { this.requestedBy = requestedBy; }
    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }
}

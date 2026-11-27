package com.finops.rpa.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name = "exception_cases")
public class ExceptionCase {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "case_code", nullable = false, unique = true, length = 64)
    private String caseCode;

    @Column(name = "batch_id", nullable = false)
    private Long batchId;

    @Column(name = "external_feed_item_id", nullable = false)
    private Long externalFeedItemId;

    @Column(name = "ledger_entry_id")
    private Long ledgerEntryId;

    @Column(name = "severity", nullable = false, length = 16)
    private String severity;

    @Column(name = "predicted_category", nullable = false, length = 40)
    private String predictedCategory;

    @Column(name = "ml_confidence", nullable = false, precision = 6, scale = 4)
    private BigDecimal mlConfidence;

    @Column(name = "rule_matched", length = 80)
    private String ruleMatched;

    @Column(name = "amount_delta_usd", nullable = false, precision = 18, scale = 4)
    private BigDecimal amountDeltaUsd = BigDecimal.ZERO;

    @Column(name = "bps_variance", nullable = false, precision = 12, scale = 4)
    private BigDecimal bpsVariance = BigDecimal.ZERO;

    @Column(name = "date_lag_hours", nullable = false, precision = 10, scale = 2)
    private BigDecimal dateLagHours = BigDecimal.ZERO;

    @Column(name = "resolution_mode", nullable = false, length = 32)
    private String resolutionMode;

    @Column(name = "sla_breached", nullable = false)
    private boolean slaBreached = false;

    @Column(name = "sla_deadline", nullable = false)
    private Instant slaDeadline;

    @Column(name = "resolution_notes", columnDefinition = "TEXT")
    private String resolutionNotes;

    @Column(name = "resolved_by", length = 64)
    private String resolvedBy;

    @Column(name = "resolved_at")
    private Instant resolvedAt;

    @Version
    @Column(name = "version", nullable = false)
    private Long version = 0L;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @PrePersist
    void onCreate() {
        Instant now = Instant.now();
        if (createdAt == null) {
            createdAt = now;
        }
        if (updatedAt == null) {
            updatedAt = now;
        }
    }

    @PreUpdate
    void onUpdate() {
        updatedAt = Instant.now();
    }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public String getCaseCode() { return caseCode; }
    public void setCaseCode(String caseCode) { this.caseCode = caseCode; }
    public Long getBatchId() { return batchId; }
    public void setBatchId(Long batchId) { this.batchId = batchId; }
    public Long getExternalFeedItemId() { return externalFeedItemId; }
    public void setExternalFeedItemId(Long externalFeedItemId) { this.externalFeedItemId = externalFeedItemId; }
    public Long getLedgerEntryId() { return ledgerEntryId; }
    public void setLedgerEntryId(Long ledgerEntryId) { this.ledgerEntryId = ledgerEntryId; }
    public String getSeverity() { return severity; }
    public void setSeverity(String severity) { this.severity = severity; }
    public String getPredictedCategory() { return predictedCategory; }
    public void setPredictedCategory(String predictedCategory) { this.predictedCategory = predictedCategory; }
    public BigDecimal getMlConfidence() { return mlConfidence; }
    public void setMlConfidence(BigDecimal mlConfidence) { this.mlConfidence = mlConfidence; }
    public String getRuleMatched() { return ruleMatched; }
    public void setRuleMatched(String ruleMatched) { this.ruleMatched = ruleMatched; }
    public BigDecimal getAmountDeltaUsd() { return amountDeltaUsd; }
    public void setAmountDeltaUsd(BigDecimal amountDeltaUsd) { this.amountDeltaUsd = amountDeltaUsd; }
    public BigDecimal getBpsVariance() { return bpsVariance; }
    public void setBpsVariance(BigDecimal bpsVariance) { this.bpsVariance = bpsVariance; }
    public BigDecimal getDateLagHours() { return dateLagHours; }
    public void setDateLagHours(BigDecimal dateLagHours) { this.dateLagHours = dateLagHours; }
    public String getResolutionMode() { return resolutionMode; }
    public void setResolutionMode(String resolutionMode) { this.resolutionMode = resolutionMode; }
    public boolean isSlaBreached() { return slaBreached; }
    public void setSlaBreached(boolean slaBreached) { this.slaBreached = slaBreached; }
    public Instant getSlaDeadline() { return slaDeadline; }
    public void setSlaDeadline(Instant slaDeadline) { this.slaDeadline = slaDeadline; }
    public String getResolutionNotes() { return resolutionNotes; }
    public void setResolutionNotes(String resolutionNotes) { this.resolutionNotes = resolutionNotes; }
    public String getResolvedBy() { return resolvedBy; }
    public void setResolvedBy(String resolvedBy) { this.resolvedBy = resolvedBy; }
    public Instant getResolvedAt() { return resolvedAt; }
    public void setResolvedAt(Instant resolvedAt) { this.resolvedAt = resolvedAt; }
    public Long getVersion() { return version; }
    public void setVersion(Long version) { this.version = version; }
    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}

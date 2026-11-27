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
@Table(name = "rpa_batches")
public class RpaBatch {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "batch_code", nullable = false, unique = true, length = 64)
    private String batchCode;

    @Column(name = "idempotency_key", nullable = false, unique = true, length = 128)
    private String idempotencyKey;

    @Column(name = "source_system", nullable = false, length = 64)
    private String sourceSystem;

    @Column(name = "status", nullable = false, length = 32)
    private String status;

    @Column(name = "total_items", nullable = false)
    private Integer totalItems = 0;

    @Column(name = "auto_matched_count", nullable = false)
    private Integer autoMatchedCount = 0;

    @Column(name = "auto_resolved_count", nullable = false)
    private Integer autoResolvedCount = 0;

    @Column(name = "hitl_required_count", nullable = false)
    private Integer hitlRequiredCount = 0;

    @Column(name = "dlq_count", nullable = false)
    private Integer dlqCount = 0;

    @Column(name = "stp_rate_pct", nullable = false, precision = 6, scale = 2)
    private BigDecimal stpRatePct = BigDecimal.ZERO;

    @Column(name = "sla_deadline", nullable = false)
    private Instant slaDeadline;

    @Column(name = "created_by", nullable = false, length = 64)
    private String createdBy = "rpa-orchestrator";

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "completed_at")
    private Instant completedAt;

    @PrePersist
    void onCreate() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
        if (status == null) {
            status = "INGESTED";
        }
        if (createdBy == null) {
            createdBy = "rpa-orchestrator";
        }
    }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public String getBatchCode() { return batchCode; }
    public void setBatchCode(String batchCode) { this.batchCode = batchCode; }
    public String getIdempotencyKey() { return idempotencyKey; }
    public void setIdempotencyKey(String idempotencyKey) { this.idempotencyKey = idempotencyKey; }
    public String getSourceSystem() { return sourceSystem; }
    public void setSourceSystem(String sourceSystem) { this.sourceSystem = sourceSystem; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public Integer getTotalItems() { return totalItems; }
    public void setTotalItems(Integer totalItems) { this.totalItems = totalItems; }
    public Integer getAutoMatchedCount() { return autoMatchedCount; }
    public void setAutoMatchedCount(Integer autoMatchedCount) { this.autoMatchedCount = autoMatchedCount; }
    public Integer getAutoResolvedCount() { return autoResolvedCount; }
    public void setAutoResolvedCount(Integer autoResolvedCount) { this.autoResolvedCount = autoResolvedCount; }
    public Integer getHitlRequiredCount() { return hitlRequiredCount; }
    public void setHitlRequiredCount(Integer hitlRequiredCount) { this.hitlRequiredCount = hitlRequiredCount; }
    public Integer getDlqCount() { return dlqCount; }
    public void setDlqCount(Integer dlqCount) { this.dlqCount = dlqCount; }
    public BigDecimal getStpRatePct() { return stpRatePct; }
    public void setStpRatePct(BigDecimal stpRatePct) { this.stpRatePct = stpRatePct; }
    public Instant getSlaDeadline() { return slaDeadline; }
    public void setSlaDeadline(Instant slaDeadline) { this.slaDeadline = slaDeadline; }
    public String getCreatedBy() { return createdBy; }
    public void setCreatedBy(String createdBy) { this.createdBy = createdBy; }
    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }
    public Instant getCompletedAt() { return completedAt; }
    public void setCompletedAt(Instant completedAt) { this.completedAt = completedAt; }
}

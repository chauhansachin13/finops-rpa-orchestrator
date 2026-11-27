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
@Table(name = "external_feed_items")
public class ExternalFeedItem {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "batch_id", nullable = false)
    private Long batchId;

    @Column(name = "feed_ref", nullable = false, length = 64)
    private String feedRef;

    @Column(name = "expected_ledger_ref", length = 64)
    private String expectedLedgerRef;

    @Column(name = "account_id", nullable = false, length = 48)
    private String accountId;

    @Column(name = "counterparty", nullable = false, length = 120)
    private String counterparty;

    @Column(name = "rail", nullable = false, length = 32)
    private String rail;

    @Column(name = "currency", nullable = false, length = 3)
    private String currency;

    @Column(name = "amount", nullable = false, precision = 18, scale = 4)
    private BigDecimal amount;

    @Column(name = "fx_rate_to_usd", nullable = false, precision = 14, scale = 6)
    private BigDecimal fxRateToUsd = BigDecimal.ONE;

    @Column(name = "usd_equivalent", nullable = false, precision = 18, scale = 4)
    private BigDecimal usdEquivalent;

    @Column(name = "feed_timestamp", nullable = false)
    private Instant feedTimestamp;

    @Column(name = "discrepancy_profile", nullable = false, length = 40)
    private String discrepancyProfile;

    @Column(name = "processing_status", nullable = false, length = 32)
    private String processingStatus = "PENDING";

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @PrePersist
    void onCreate() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
        if (processingStatus == null) {
            processingStatus = "PENDING";
        }
    }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Long getBatchId() { return batchId; }
    public void setBatchId(Long batchId) { this.batchId = batchId; }
    public String getFeedRef() { return feedRef; }
    public void setFeedRef(String feedRef) { this.feedRef = feedRef; }
    public String getExpectedLedgerRef() { return expectedLedgerRef; }
    public void setExpectedLedgerRef(String expectedLedgerRef) { this.expectedLedgerRef = expectedLedgerRef; }
    public String getAccountId() { return accountId; }
    public void setAccountId(String accountId) { this.accountId = accountId; }
    public String getCounterparty() { return counterparty; }
    public void setCounterparty(String counterparty) { this.counterparty = counterparty; }
    public String getRail() { return rail; }
    public void setRail(String rail) { this.rail = rail; }
    public String getCurrency() { return currency; }
    public void setCurrency(String currency) { this.currency = currency; }
    public BigDecimal getAmount() { return amount; }
    public void setAmount(BigDecimal amount) { this.amount = amount; }
    public BigDecimal getFxRateToUsd() { return fxRateToUsd; }
    public void setFxRateToUsd(BigDecimal fxRateToUsd) { this.fxRateToUsd = fxRateToUsd; }
    public BigDecimal getUsdEquivalent() { return usdEquivalent; }
    public void setUsdEquivalent(BigDecimal usdEquivalent) { this.usdEquivalent = usdEquivalent; }
    public Instant getFeedTimestamp() { return feedTimestamp; }
    public void setFeedTimestamp(Instant feedTimestamp) { this.feedTimestamp = feedTimestamp; }
    public String getDiscrepancyProfile() { return discrepancyProfile; }
    public void setDiscrepancyProfile(String discrepancyProfile) { this.discrepancyProfile = discrepancyProfile; }
    public String getProcessingStatus() { return processingStatus; }
    public void setProcessingStatus(String processingStatus) { this.processingStatus = processingStatus; }
    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }
}

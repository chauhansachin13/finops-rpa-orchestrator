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
@Table(name = "ledger_entries")
public class LedgerEntry {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "ledger_ref", nullable = false, unique = true, length = 64)
    private String ledgerRef;

    @Column(name = "account_id", nullable = false, length = 48)
    private String accountId;

    @Column(name = "counterparty", nullable = false, length = 120)
    private String counterparty;

    @Column(name = "rail", nullable = false, length = 32)
    private String rail;

    @Column(name = "instrument_or_invoice", nullable = false, length = 80)
    private String instrumentOrInvoice;

    @Column(name = "currency", nullable = false, length = 3)
    private String currency;

    @Column(name = "amount", nullable = false, precision = 18, scale = 4)
    private BigDecimal amount;

    @Column(name = "usd_equivalent", nullable = false, precision = 18, scale = 4)
    private BigDecimal usdEquivalent;

    @Column(name = "value_date", nullable = false)
    private Instant valueDate;

    @Column(name = "settlement_status", nullable = false, length = 32)
    private String settlementStatus;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @PrePersist
    void onCreate() {
        if (createdAt == null) {
            createdAt = Instant.now();
        }
        if (settlementStatus == null) {
            settlementStatus = "OPEN";
        }
    }

    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public String getLedgerRef() { return ledgerRef; }
    public void setLedgerRef(String ledgerRef) { this.ledgerRef = ledgerRef; }
    public String getAccountId() { return accountId; }
    public void setAccountId(String accountId) { this.accountId = accountId; }
    public String getCounterparty() { return counterparty; }
    public void setCounterparty(String counterparty) { this.counterparty = counterparty; }
    public String getRail() { return rail; }
    public void setRail(String rail) { this.rail = rail; }
    public String getInstrumentOrInvoice() { return instrumentOrInvoice; }
    public void setInstrumentOrInvoice(String instrumentOrInvoice) { this.instrumentOrInvoice = instrumentOrInvoice; }
    public String getCurrency() { return currency; }
    public void setCurrency(String currency) { this.currency = currency; }
    public BigDecimal getAmount() { return amount; }
    public void setAmount(BigDecimal amount) { this.amount = amount; }
    public BigDecimal getUsdEquivalent() { return usdEquivalent; }
    public void setUsdEquivalent(BigDecimal usdEquivalent) { this.usdEquivalent = usdEquivalent; }
    public Instant getValueDate() { return valueDate; }
    public void setValueDate(Instant valueDate) { this.valueDate = valueDate; }
    public String getSettlementStatus() { return settlementStatus; }
    public void setSettlementStatus(String settlementStatus) { this.settlementStatus = settlementStatus; }
    public Instant getCreatedAt() { return createdAt; }
    public void setCreatedAt(Instant createdAt) { this.createdAt = createdAt; }
}

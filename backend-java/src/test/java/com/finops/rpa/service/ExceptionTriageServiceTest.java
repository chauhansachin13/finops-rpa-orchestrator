package com.finops.rpa.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.finops.rpa.domain.ExceptionCase;
import com.finops.rpa.domain.ExternalFeedItem;
import com.finops.rpa.domain.RpaBatch;
import com.finops.rpa.dto.ApiDtos.ResolveExceptionRequest;
import com.finops.rpa.repository.ExceptionCaseRepository;
import com.finops.rpa.repository.ExternalFeedItemRepository;
import com.finops.rpa.repository.RpaBatchRepository;
import java.math.BigDecimal;
import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

@SpringBootTest
@ActiveProfiles("test")
@Transactional
class ExceptionTriageServiceTest {

    @Autowired
    private ExceptionTriageService triageService;

    @Autowired
    private SlaEscalationScheduler slaEscalator;

    @Autowired
    private RpaBatchRepository batchRepository;

    @Autowired
    private ExternalFeedItemRepository feedItemRepository;

    @Autowired
    private ExceptionCaseRepository exceptionRepository;

    @Test
    void enforcesOptimisticLockAndEscalatesBreachedSla() {
        RpaBatch batch = new RpaBatch();
        batch.setBatchCode("BATCH-TRIAGE-1");
        batch.setIdempotencyKey("idem-triage-1");
        batch.setSourceSystem("TEST_SYS");
        batch.setStatus("PARTIAL_EXCEPTION");
        batch.setTotalItems(1);
        batch.setHitlRequiredCount(1);
        batch.setSlaDeadline(Instant.now().minusSeconds(300));
        batch = batchRepository.save(batch);

        ExternalFeedItem feed = new ExternalFeedItem();
        feed.setBatchId(batch.getId());
        feed.setFeedRef("FEED-TRIAGE-1");
        feed.setAccountId("ACC-1");
        feed.setCounterparty("BNY Mellon");
        feed.setRail("SWIFT_MT940");
        feed.setCurrency("USD");
        feed.setAmount(new BigDecimal("10000.0000"));
        feed.setUsdEquivalent(new BigDecimal("10000.0000"));
        feed.setFeedTimestamp(Instant.now());
        feed.setDiscrepancyProfile("FEE_VARIANCE");
        feed.setProcessingStatus("EXCEPTION_OPEN");
        feed = feedItemRepository.save(feed);

        ExceptionCase ec = new ExceptionCase();
        ec.setCaseCode("EXC-TRIAGE-1");
        ec.setBatchId(batch.getId());
        ec.setExternalFeedItemId(feed.getId());
        ec.setSeverity("MEDIUM");
        ec.setPredictedCategory("FEE_VARIANCE");
        ec.setMlConfidence(new BigDecimal("0.9400"));
        ec.setAmountDeltaUsd(new BigDecimal("125.0000"));
        ec.setBpsVariance(new BigDecimal("12.5000"));
        ec.setDateLagHours(new BigDecimal("1.00"));
        ec.setResolutionMode("HITL_REQUIRED");
        ec.setSlaDeadline(Instant.now().minusSeconds(60));
        ec = exceptionRepository.save(ec);

        int escalated = slaEscalator.escalateBreachedExceptions();
        assertThat(escalated).isEqualTo(1);
        ExceptionCase afterSla = exceptionRepository.findById(ec.getId()).orElseThrow();
        assertThat(afterSla.isSlaBreached()).isTrue();
        assertThat(afterSla.getSeverity()).isEqualTo("HIGH");

        // Stale expectedVersion triggers optimistic locking conflict
        assertThatThrownBy(() -> triageService.resolveException(
                afterSla.getId(),
                new ResolveExceptionRequest("APPROVE_POST", "alice", "Stale write", 999L)
        )).isInstanceOf(ObjectOptimisticLockingFailureException.class);

        var resolved = triageService.resolveException(
                afterSla.getId(),
                new ResolveExceptionRequest("APPROVE_POST", "alice", "Confirmed wire fee schedule", afterSla.getVersion())
        );
        assertThat(resolved.resolutionMode()).isEqualTo("APPROVED_BY_OPS");
        assertThat(resolved.resolvedBy()).isEqualTo("alice");
    }
}

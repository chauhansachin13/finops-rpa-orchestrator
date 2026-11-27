package com.finops.rpa.service;

import com.finops.rpa.domain.ExceptionCase;
import com.finops.rpa.repository.ExceptionCaseRepository;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class SlaEscalationScheduler {

    private static final Logger log = LoggerFactory.getLogger(SlaEscalationScheduler.class);
    private static final List<String> OPEN_MODES = List.of("HITL_REQUIRED", "DEAD_LETTER");

    private final ExceptionCaseRepository exceptionRepository;
    private final AuditService auditService;

    public SlaEscalationScheduler(ExceptionCaseRepository exceptionRepository, AuditService auditService) {
        this.exceptionRepository = exceptionRepository;
        this.auditService = auditService;
    }

    @Scheduled(fixedDelayString = "${finops.sla.scan-interval-ms:30000}")
    @Transactional
    public int escalateBreachedExceptions() {
        Instant now = Instant.now();
        List<ExceptionCase> overdue = exceptionRepository
                .findByResolutionModeInAndSlaBreachedFalseAndSlaDeadlineBefore(OPEN_MODES, now);

        for (ExceptionCase ec : overdue) {
            String prevSeverity = ec.getSeverity();
            ec.setSlaBreached(true);
            if ("LOW".equals(prevSeverity) || "MEDIUM".equals(prevSeverity)) {
                ec.setSeverity("HIGH");
            }
            exceptionRepository.save(ec);

            auditService.record(
                    "SLA_ESCALATOR",
                    ec.getCaseCode(),
                    "SLA_BREACH_FLAGGED",
                    "sla-escalator-scheduler",
                    prevSeverity,
                    ec.getSeverity(),
                    Map.of(
                            "exceptionId", ec.getId(),
                            "resolutionMode", ec.getResolutionMode(),
                            "slaDeadline", ec.getSlaDeadline().toString()
                    )
            );
        }

        if (!overdue.isEmpty()) {
            log.warn("SLA Escalator flagged {} overdue exception case(s)", overdue.size());
        }
        return overdue.size();
    }
}

package com.finops.rpa.repository;

import com.finops.rpa.domain.ExceptionCase;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ExceptionCaseRepository extends JpaRepository<ExceptionCase, Long> {
    Optional<ExceptionCase> findByCaseCode(String caseCode);
    List<ExceptionCase> findAllByOrderBySlaDeadlineAsc();
    List<ExceptionCase> findByBatchIdOrderBySlaDeadlineAsc(Long batchId);
    List<ExceptionCase> findByResolutionModeInAndSlaBreachedFalseAndSlaDeadlineBefore(
            List<String> resolutionModes,
            Instant cutoff
    );
    long countByResolutionMode(String resolutionMode);
    long countBySlaBreachedTrueAndResolutionModeIn(List<String> resolutionModes);
}

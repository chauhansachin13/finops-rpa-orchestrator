package com.finops.rpa.repository;

import com.finops.rpa.domain.RpaBotRun;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface RpaBotRunRepository extends JpaRepository<RpaBotRun, Long> {
    Optional<RpaBotRun> findByRunIdempotencyKey(String runIdempotencyKey);
    List<RpaBotRun> findByBatchIdOrderByStartedAtDesc(Long batchId);
    List<RpaBotRun> findByState(String state);
}

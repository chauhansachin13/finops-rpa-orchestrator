package com.finops.rpa.repository;

import com.finops.rpa.domain.RpaBatch;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface RpaBatchRepository extends JpaRepository<RpaBatch, Long> {
    Optional<RpaBatch> findByIdempotencyKey(String idempotencyKey);
    Optional<RpaBatch> findByBatchCode(String batchCode);
    List<RpaBatch> findAllByOrderByCreatedAtDesc();
}

package com.finops.rpa.repository;

import com.finops.rpa.domain.AuditTrailEntry;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface AuditTrailRepository extends JpaRepository<AuditTrailEntry, Long> {
    List<AuditTrailEntry> findTop150ByOrderByCreatedAtDesc();
    List<AuditTrailEntry> findByEntityTypeOrderByCreatedAtDesc(String entityType);
}

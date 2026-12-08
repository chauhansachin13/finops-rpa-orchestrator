package com.finops.rpa.repository;

import com.finops.rpa.domain.AgentInvestigation;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface AgentInvestigationRepository extends JpaRepository<AgentInvestigation, Long> {
    List<AgentInvestigation> findByExceptionCaseIdOrderByCreatedAtDesc(Long exceptionCaseId);
}

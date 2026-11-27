package com.finops.rpa.controller;

import com.finops.rpa.domain.AuditTrailEntry;
import com.finops.rpa.repository.AuditTrailRepository;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/audit")
public class AuditController {

    private final AuditTrailRepository auditTrailRepository;

    public AuditController(AuditTrailRepository auditTrailRepository) {
        this.auditTrailRepository = auditTrailRepository;
    }

    @GetMapping
    public List<AuditTrailEntry> listAuditEvents(
            @RequestParam(required = false) String entityType
    ) {
        if (entityType != null && !entityType.isBlank()) {
            return auditTrailRepository.findByEntityTypeOrderByCreatedAtDesc(entityType.trim());
        }
        return auditTrailRepository.findTop150ByOrderByCreatedAtDesc();
    }
}

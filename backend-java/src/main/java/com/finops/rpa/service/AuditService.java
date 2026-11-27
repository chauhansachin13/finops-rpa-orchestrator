package com.finops.rpa.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.finops.rpa.domain.AuditTrailEntry;
import com.finops.rpa.repository.AuditTrailRepository;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuditService {

    private final AuditTrailRepository auditTrailRepository;
    private final ObjectMapper objectMapper;

    public AuditService(AuditTrailRepository auditTrailRepository, ObjectMapper objectMapper) {
        this.auditTrailRepository = auditTrailRepository;
        this.objectMapper = objectMapper;
    }

    @Transactional
    public AuditTrailEntry record(
            String entityType,
            String entityId,
            String action,
            String actor,
            String previousState,
            String newState,
            Map<String, Object> details
    ) {
        AuditTrailEntry entry = new AuditTrailEntry();
        entry.setEventUuid("evt-" + UUID.randomUUID());
        entry.setEntityType(entityType);
        entry.setEntityId(entityId);
        entry.setAction(action);
        entry.setActor(actor);
        entry.setPreviousState(previousState);
        entry.setNewState(newState);
        entry.setDetailsJson(serializeDetails(details));
        return auditTrailRepository.save(entry);
    }

    private String serializeDetails(Map<String, Object> details) {
        try {
            return objectMapper.writeValueAsString(details != null ? details : Map.of());
        } catch (JsonProcessingException e) {
            return "{}";
        }
    }
}

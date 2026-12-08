package com.finops.rpa.controller;

import com.finops.rpa.dto.ApiDtos.AgentInvestigationView;
import com.finops.rpa.dto.ApiDtos.ExceptionCaseView;
import com.finops.rpa.dto.ApiDtos.InvestigateExceptionRequest;
import com.finops.rpa.dto.ApiDtos.ResolveExceptionRequest;
import com.finops.rpa.service.AccessControlService;
import com.finops.rpa.service.ExceptionTriageService;
import jakarta.validation.Valid;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/exceptions")
public class ExceptionController {

    private final ExceptionTriageService triageService;
    private final AccessControlService accessControlService;

    public ExceptionController(
            ExceptionTriageService triageService,
            AccessControlService accessControlService
    ) {
        this.triageService = triageService;
        this.accessControlService = accessControlService;
    }

    @GetMapping
    public List<ExceptionCaseView> listExceptions(
            @RequestParam(required = false) String resolutionMode,
            @RequestParam(required = false) String category,
            @RequestParam(required = false) String severity
    ) {
        return triageService.listExceptions(resolutionMode, category, severity);
    }

    @GetMapping("/{id}")
    public ExceptionCaseView getException(@PathVariable Long id) {
        return triageService.getException(id);
    }

    @PostMapping("/{id}/resolve")
    public ExceptionCaseView resolveException(
            @PathVariable Long id,
            @Valid @RequestBody ResolveExceptionRequest request,
            @RequestHeader(value = "X-FinOps-Role", defaultValue = "OPS_CHECKER") String role
    ) {
        return triageService.resolveException(id, request, role);
    }

    @PostMapping("/{id}/replay")
    public ExceptionCaseView replayDeadLetterException(
            @PathVariable Long id,
            @RequestParam(defaultValue = "ops-workbench") String actor,
            @RequestHeader(value = "X-FinOps-Role", defaultValue = "OPS_CHECKER") String role
    ) {
        accessControlService.requireCheckerAuthority(role, "DLQ case replay");
        return triageService.replayDeadLetterException(id, actor);
    }

    @PostMapping("/{id}/investigate")
    public AgentInvestigationView investigateException(
            @PathVariable Long id,
            @RequestBody(required = false) InvestigateExceptionRequest request,
            @RequestHeader(value = "X-FinOps-Role", defaultValue = "OPS_CHECKER") String role
    ) {
        return triageService.investigateWithAgent(id, request, role);
    }

    @GetMapping("/{id}/investigations")
    public List<AgentInvestigationView> listInvestigations(@PathVariable Long id) {
        return triageService.listInvestigations(id);
    }
}

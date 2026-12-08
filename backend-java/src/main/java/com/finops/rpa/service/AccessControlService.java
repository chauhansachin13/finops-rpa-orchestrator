package com.finops.rpa.service;

import java.math.BigDecimal;
import java.util.Locale;
import java.util.Set;
import org.springframework.stereotype.Service;

@Service
public class AccessControlService {

    public static final BigDecimal MAKER_CHECKER_THRESHOLD_USD = new BigDecimal("5000.00");
    private static final Set<String> VALID_ROLES = Set.of("OPS_ANALYST", "OPS_CHECKER", "AUDITOR", "ADMIN");

    public static class ForbiddenRoleException extends RuntimeException {
        public ForbiddenRoleException(String message) {
            super(message);
        }
    }

    public String normalizeRole(String rawRole) {
        if (rawRole == null || rawRole.isBlank()) {
            return "OPS_CHECKER";
        }
        String upper = rawRole.trim().toUpperCase(Locale.ROOT);
        if (!VALID_ROLES.contains(upper)) {
            throw new ForbiddenRoleException("Unknown FinOps RBAC role: " + rawRole);
        }
        return upper;
    }

    public void requireWriteAccess(String rawRole, String operation) {
        String role = normalizeRole(rawRole);
        if ("AUDITOR".equals(role)) {
            throw new ForbiddenRoleException("AUDITOR role is strictly read-only; cannot execute " + operation);
        }
    }

    public void requireCheckerAuthority(String rawRole, String operation) {
        String role = normalizeRole(rawRole);
        if (!"OPS_CHECKER".equals(role) && !"ADMIN".equals(role)) {
            throw new ForbiddenRoleException(
                    "Maker-Checker control: " + operation + " requires OPS_CHECKER or ADMIN role (received " + role + ")"
            );
        }
    }

    public void enforceExceptionResolutionAccess(String rawRole, BigDecimal amountDeltaUsd, String category) {
        requireWriteAccess(rawRole, "exception resolution");
        String role = normalizeRole(rawRole);
        boolean highValue = amountDeltaUsd != null && amountDeltaUsd.compareTo(MAKER_CHECKER_THRESHOLD_USD) > 0;
        boolean critical = "CRITICAL_BREAK".equalsIgnoreCase(category);
        if ((highValue || critical) && "OPS_ANALYST".equals(role)) {
            throw new ForbiddenRoleException(
                    "Maker-Checker control: delta > $5,000 or CRITICAL_BREAK requires OPS_CHECKER approval"
            );
        }
    }
}

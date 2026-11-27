package com.finops.rpa.controller;

import com.finops.rpa.domain.LedgerEntry;
import com.finops.rpa.repository.LedgerEntryRepository;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/ledger")
public class LedgerController {

    private final LedgerEntryRepository ledgerRepository;

    public LedgerController(LedgerEntryRepository ledgerRepository) {
        this.ledgerRepository = ledgerRepository;
    }

    @GetMapping
    public List<LedgerEntry> listLedgerEntries() {
        return ledgerRepository.findAllByOrderByValueDateDesc();
    }
}

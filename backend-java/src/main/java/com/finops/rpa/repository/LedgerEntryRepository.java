package com.finops.rpa.repository;

import com.finops.rpa.domain.LedgerEntry;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface LedgerEntryRepository extends JpaRepository<LedgerEntry, Long> {
    Optional<LedgerEntry> findByLedgerRef(String ledgerRef);
    List<LedgerEntry> findByLedgerRefIn(Collection<String> ledgerRefs);
    List<LedgerEntry> findAllByOrderByValueDateDesc();
}

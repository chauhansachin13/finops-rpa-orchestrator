package com.finops.rpa.repository;

import com.finops.rpa.domain.ExternalFeedItem;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface ExternalFeedItemRepository extends JpaRepository<ExternalFeedItem, Long> {
    List<ExternalFeedItem> findByBatchIdOrderByIdAsc(Long batchId);

    @Query("""
            SELECT f.counterparty,
                   COUNT(f),
                   SUM(CASE WHEN f.processingStatus IN ('EXCEPTION_OPEN', 'DEAD_LETTER', 'RESOLVED') THEN 1 ELSE 0 END)
            FROM ExternalFeedItem f
            GROUP BY f.counterparty
            """)
    List<Object[]> summarizeCounterpartyBreakRates();
}

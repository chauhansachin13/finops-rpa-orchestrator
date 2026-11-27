package com.finops.rpa.repository;

import com.finops.rpa.domain.ExternalFeedItem;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ExternalFeedItemRepository extends JpaRepository<ExternalFeedItem, Long> {
    List<ExternalFeedItem> findByBatchIdOrderByIdAsc(Long batchId);
}

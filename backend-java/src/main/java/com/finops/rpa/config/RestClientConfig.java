package com.finops.rpa.config;

import java.time.Duration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.RestClient;

@Configuration
public class RestClientConfig {

    @Bean
    public RestClient rpaWorkerRestClient(AppProperties properties) {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(Duration.ofMillis(properties.rpaWorker().connectTimeoutMs()));
        factory.setReadTimeout(Duration.ofMillis(properties.rpaWorker().readTimeoutMs()));

        RestClient.Builder builder = RestClient.builder()
                .baseUrl(properties.rpaWorker().baseUrl())
                .requestFactory(factory);
        if (properties.rpaWorker().apiKey() != null && !properties.rpaWorker().apiKey().isBlank()) {
            builder.defaultHeader("X-Worker-Api-Key", properties.rpaWorker().apiKey());
        }
        return builder.build();
    }
}

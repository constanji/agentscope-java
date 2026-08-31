/*
 * Copyright 2024-2026 the original author or authors.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *      http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
package io.agentscope.builder.web.managed;

import io.agentscope.builder.control.ControlPlaneClient;
import io.agentscope.builder.web.catalog.spec.AgentModelBinding;
import io.agentscope.core.model.Model;
import io.agentscope.extensions.model.dashscope.DashScopeChatModel;
import io.agentscope.extensions.model.openai.OpenAIChatModel;
import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/**
 * Resolves {@link AgentModelBinding} into a concrete {@link Model}, preferring Vault credentials
 * via the control-plane internal resolve API and falling back to the data-plane default model.
 */
@Service
public class ModelBindingResolver {

    private static final Logger log = LoggerFactory.getLogger(ModelBindingResolver.class);

    private final ControlPlaneClient controlPlaneClient;
    private final Model defaultModel;
    private final String dashscopeApiKey;
    private final String defaultDashscopeModel;
    private final ConcurrentHashMap<String, CachedModel> cache = new ConcurrentHashMap<>();

    public ModelBindingResolver(
            ControlPlaneClient controlPlaneClient,
            @org.springframework.beans.factory.annotation.Autowired(required = false)
                    Model defaultModel,
            @org.springframework.beans.factory.annotation.Autowired(required = false)
                    Environment environment) {
        this.controlPlaneClient = controlPlaneClient;
        this.defaultModel = defaultModel;
        this.dashscopeApiKey =
                environment == null ? "" : environment.getProperty("builder.dashscope.api-key", "");
        this.defaultDashscopeModel =
                environment == null
                        ? "qwen-max"
                        : environment.getProperty("builder.dashscope.model-name", "qwen-max");
    }

    /**
     * Effective binding: session override → snapshot binding → {@code { model: snapshot.model }}.
     */
    @SuppressWarnings("unchecked")
    public AgentModelBinding resolveBinding(
            AgentVersionSnapshot snapshot, Map<String, Object> overrides) {
        if (overrides != null && overrides.get("modelBinding") instanceof Map<?, ?> raw) {
            return mapToBinding((Map<String, Object>) raw);
        }
        if (overrides != null
                && overrides.get("modelBinding") == null
                && overrides.containsKey("modelBinding")) {
            // Explicit null clears override; fall through to snapshot.
        }
        if (snapshot != null && snapshot.modelBinding() != null) {
            return snapshot.modelBinding();
        }
        if (overrides != null
                && overrides.get("model") instanceof String model
                && !model.isBlank()) {
            return new AgentModelBinding(null, model, null);
        }
        if (snapshot != null && snapshot.model() != null && !snapshot.model().isBlank()) {
            return new AgentModelBinding(null, snapshot.model(), null);
        }
        return null;
    }

    public Model resolveModel(String ownerId, AgentModelBinding binding) {
        if (binding == null
                || (binding.credentialId() == null || binding.credentialId().isBlank())
                        && (binding.model() == null || binding.model().isBlank())) {
            if (defaultModel != null) {
                return defaultModel;
            }
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, "model_unavailable: no model binding or default model");
        }

        String credentialId = binding.credentialId();
        if (credentialId == null || credentialId.isBlank()) {
            // The default bean is safe only when the requested model is the bean's model.
            if (defaultModel != null
                    && (binding.model() == null
                            || binding.model().isBlank()
                            || defaultDashscopeModel.equals(binding.model()))) {
                return defaultModel;
            }
            if (!dashscopeApiKey.isBlank()
                    && binding.model() != null
                    && !binding.model().isBlank()
                    && isDashScopeModelId(binding.model())) {
                return DashScopeChatModel.builder()
                        .apiKey(dashscopeApiKey)
                        .modelName(binding.model())
                        .build();
            }
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "model_unavailable: bind a model endpoint credential for \""
                            + Objects.toString(binding.model(), "")
                            + "\"");
        }

        String cacheKey =
                ownerId
                        + "|"
                        + credentialId
                        + "|"
                        + Objects.toString(binding.model(), "")
                        + "|"
                        + Objects.toString(binding.parameters(), "");
        CachedModel cached = cache.get(cacheKey);
        if (cached != null && !cached.expired()) {
            return cached.model();
        }

        ControlPlaneClient.CredentialSecret cred =
                controlPlaneClient.resolveCredential(ownerId, credentialId);
        Model built = buildFromCredential(cred, binding);
        cache.put(cacheKey, new CachedModel(built, System.currentTimeMillis() + 5 * 60_000L));
        return built;
    }

    /** Drop cached clients for a credential (after rotate/delete). */
    public void invalidateCredential(String credentialId) {
        if (credentialId == null) {
            return;
        }
        cache.keySet().removeIf(k -> k.contains("|" + credentialId + "|"));
    }

    private Model buildFromCredential(
            ControlPlaneClient.CredentialSecret cred, AgentModelBinding binding) {
        String type = cred.type() == null ? "" : cred.type().trim();
        String modelName =
                binding.model() != null && !binding.model().isBlank()
                        ? binding.model()
                        : "qwen-max";
        return switch (type) {
            case "dashscope" ->
                    DashScopeChatModel.builder().apiKey(cred.secret()).modelName(modelName).build();
            case "openai_compatible" -> {
                validateModelEndpoint(cred.baseUrl());
                var b = OpenAIChatModel.builder().apiKey(cred.secret()).modelName(modelName);
                if (cred.baseUrl() != null && !cred.baseUrl().isBlank()) {
                    b.baseUrl(cred.baseUrl());
                }
                yield b.build();
            }
            default -> {
                log.warn("Unsupported model credential type={} id={}", type, cred.id());
                throw new ResponseStatusException(
                        HttpStatus.BAD_REQUEST, "model_provider_unsupported: " + type);
            }
        };
    }

    private static void validateModelEndpoint(String raw) {
        try {
            URI uri = URI.create(raw == null ? "" : raw.trim());
            if (!"https".equalsIgnoreCase(uri.getScheme())) {
                throw modelError("model_ssrf_blocked: endpoint must use https");
            }
            int port = uri.getPort();
            if (port != -1 && port != 443 && port != 8443 && port != 80) {
                throw modelError("model_ssrf_blocked: endpoint port is not allowed");
            }
            if (uri.getUserInfo() != null || uri.getHost() == null) {
                throw modelError("model_ssrf_blocked: invalid endpoint");
            }
            for (InetAddress address : InetAddress.getAllByName(uri.getHost())) {
                if (isProxyFakeIPv4(address)) {
                    continue;
                }
                if (address.isAnyLocalAddress()
                        || address.isLoopbackAddress()
                        || address.isLinkLocalAddress()
                        || address.isSiteLocalAddress()
                        || address.getHostAddress().startsWith("169.254.")) {
                    throw modelError("model_ssrf_blocked: private endpoint");
                }
            }
        } catch (UnknownHostException | IllegalArgumentException ex) {
            throw modelError("model_ssrf_blocked: endpoint cannot be resolved");
        } catch (ResponseStatusException ex) {
            throw ex;
        }
    }

    private static boolean isDashScopeModelId(String model) {
        String id = model.trim().toLowerCase();
        return id.startsWith("qwen") || id.startsWith("dashscope:");
    }

    /**
     * Clash / Surge / Quantumult fake-ip (RFC 2544 {@code 198.18.0.0/15}). DNS for a public LLM
     * host often lands here when a local TUN proxy is on; blocking it makes every endpoint look
     * private.
     */
    private static boolean isProxyFakeIPv4(InetAddress address) {
        if (address == null) {
            return false;
        }
        byte[] raw = address.getAddress();
        if (raw == null || raw.length != 4) {
            return false;
        }
        int b0 = raw[0] & 0xff;
        int b1 = raw[1] & 0xff;
        return b0 == 198 && (b1 == 18 || b1 == 19);
    }

    private static ResponseStatusException modelError(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }

    @SuppressWarnings("unchecked")
    private static AgentModelBinding mapToBinding(Map<String, Object> raw) {
        String credentialId =
                raw.get("credentialId") instanceof String s && !s.isBlank() ? s : null;
        String model = raw.get("model") instanceof String s ? s : "";
        Map<String, Object> parameters =
                raw.get("parameters") instanceof Map<?, ?> m ? (Map<String, Object>) m : null;
        return new AgentModelBinding(credentialId, model, parameters);
    }

    private record CachedModel(Model model, long expiresAtMs) {
        boolean expired() {
            return System.currentTimeMillis() > expiresAtMs;
        }
    }
}

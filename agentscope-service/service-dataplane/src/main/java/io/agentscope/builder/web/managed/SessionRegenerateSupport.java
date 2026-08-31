/*
 * Copyright 2024-2026 the original author or authors.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * you may obtain a copy of the License at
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

import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.state.AgentState;
import java.util.List;
import java.util.Map;

/**
 * LibreChat / Python regenerate semantics for managed sessions: reuse the last
 * {@code user.message} without appending a new one, and drop that turn's assistant
 * (and tool) tail from the agent context so the model does not see the discarded
 * sibling.
 */
public final class SessionRegenerateSupport {

    private SessionRegenerateSupport() {}

    public static String lastUserMessageText(List<SessionEventDto> events) {
        if (events == null || events.isEmpty()) {
            return "";
        }
        for (int i = events.size() - 1; i >= 0; i--) {
            SessionEventDto event = events.get(i);
            if (!SessionEventTypes.USER_MESSAGE.equals(event.type())) {
                continue;
            }
            String text = payloadUserText(event.payload());
            if (!text.isBlank()) {
                return text;
            }
        }
        return "";
    }

    static String payloadUserText(Map<String, Object> payload) {
        if (payload == null || payload.isEmpty()) {
            return "";
        }
        for (String key : List.of("text", "message", "content")) {
            Object value = payload.get(key);
            if (value == null) {
                continue;
            }
            String text = String.valueOf(value).trim();
            if (!text.isEmpty()) {
                return text;
            }
        }
        return "";
    }

    /**
     * Context = conversation up to (and including) the last user message. Trailing
     * assistant / tool messages of the regenerated turn are removed. Compaction
     * summary is cleared, matching Python {@code rebuild_context_for_regenerate}.
     */
    public static void prepareAgentContext(AgentState state, String lastUserText) {
        if (state == null) {
            return;
        }
        List<Msg> ctx = state.contextMutable();
        trimTrailingNonUser(ctx);
        if (ctx.isEmpty() || ctx.get(ctx.size() - 1).getRole() != MsgRole.USER) {
            if (lastUserText != null && !lastUserText.isBlank()) {
                ctx.add(Msg.builder().role(MsgRole.USER).textContent(lastUserText).build());
            }
        }
        state.setSummary("");
    }

    static void trimTrailingNonUser(List<Msg> context) {
        if (context == null || context.isEmpty()) {
            return;
        }
        while (!context.isEmpty() && context.get(context.size() - 1).getRole() != MsgRole.USER) {
            context.remove(context.size() - 1);
        }
    }
}

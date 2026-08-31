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

import static org.assertj.core.api.Assertions.assertThat;

import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.state.AgentState;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class SessionRegenerateSupportTest {

    @Test
    void lastUserMessageTextSkipsLaterNonUserEvents() {
        List<SessionEventDto> events =
                List.of(
                        event("user.message", Map.of("text", "first")),
                        event("agent.message", Map.of("text", "reply")),
                        event("user.message", Map.of("text", "latest question")),
                        event("agent.message", Map.of("text", "old reply")),
                        event("user.regenerate", Map.of("text", "latest question")));
        assertThat(SessionRegenerateSupport.lastUserMessageText(events))
                .isEqualTo("latest question");
    }

    @Test
    void lastUserMessageTextIsEmptyWithoutUserMessage() {
        assertThat(SessionRegenerateSupport.lastUserMessageText(List.of())).isEmpty();
        assertThat(
                        SessionRegenerateSupport.lastUserMessageText(
                                List.of(event("agent.message", Map.of("text", "hi")))))
                .isEmpty();
    }

    @Test
    void trimTrailingNonUserLeavesTheLastUserMessage() {
        List<Msg> context = new ArrayList<>();
        context.add(Msg.builder().role(MsgRole.USER).textContent("q1").build());
        context.add(Msg.builder().role(MsgRole.ASSISTANT).textContent("a1").build());
        context.add(Msg.builder().role(MsgRole.USER).textContent("q2").build());
        context.add(Msg.builder().role(MsgRole.ASSISTANT).textContent("a2").build());
        context.add(Msg.builder().role(MsgRole.TOOL).textContent("tool out").build());

        SessionRegenerateSupport.trimTrailingNonUser(context);

        assertThat(context).hasSize(3);
        assertThat(context.get(2).getRole()).isEqualTo(MsgRole.USER);
        assertThat(context.get(2).getTextContent()).isEqualTo("q2");
    }

    @Test
    void prepareAgentContextInjectsLastUserWhenMemoryIsEmpty() {
        AgentState state = AgentState.builder().summary("stale compaction").build();
        SessionRegenerateSupport.prepareAgentContext(state, "retry me");
        assertThat(state.getSummary()).isEmpty();
        assertThat(state.getContext()).hasSize(1);
        assertThat(state.getContext().get(0).getRole()).isEqualTo(MsgRole.USER);
        assertThat(state.getContext().get(0).getTextContent()).isEqualTo("retry me");
    }

    private static SessionEventDto event(String type, Map<String, Object> payload) {
        return new SessionEventDto("evt", "sess", 1L, type, payload, 1L, 1L);
    }
}

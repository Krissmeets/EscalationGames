# Escalation card and games

An escalation card for Agentforce web chat, with two small games for customers who wait for a human agent.

The card is a Lightning web component that an agent can show instead of a plain text answer. It shows the current wait time and offers Paddle Ball (Pong) and Snake while the customer waits. It connects the customer to the queue after a short moment or when they press **Connect**. The latest game score is saved on the chat session, so the service rep can see it.

The repo also holds a small demo agent, `wismo`, that shows the card in action. The agent is only there to demonstrate the components. The card, the games and the Apex behind them are the point.

## The components

All source is under `force-app/main/default/`.

| Component | What it does |
|---|---|
| `lightningTypes/escalationCard` | Lightning type `c__escalationCard`. Maps the output of an agent action to the card, for web chat and desktop |
| `lwc/escalationCard` | The card. Shows the wait message, refreshes it every 5 seconds, hosts the games and connects the customer |
| `lwc/paddleGame` | Pong against the computer. Three difficulty levels, rounds of 10 games, arrow keys or on-screen buttons |
| `lwc/snakeGame` | Snake with 5 levels, unlimited retries, a Pause button, arrow keys or an on-screen pad |
| `classes/GetEscalationDetails`, `EscalationDetails` | Agent action. Fills in the wait message on the messaging session and returns the card data |
| `classes/EscalationController` | Lets the card refresh the wait message |
| `classes/GameResultController` | Lets the games save the score on the messaging session |
| `objects/MessagingSession` fields `Wait_Message__c`, `Game_Result__c` | Where the wait message and the latest score live |
| `permissionsets/Wismo_Chat_Guest_Access` | Gives the site guest user access to the two controllers |
| `permissionsets/Wismo_Agent_Access` | Gives the agent user access to the action |
| `*Test` classes | Apex tests for the three classes |

The wait message is the number of customers waiting in the queue `wismo_messages`. Game scores are saved with a prefix, for example `pong: Medium | Round 1 | Game 3/10 | You 4-2 CPU | Rounds 0-0` or `snake: Level 2 | L1 1:12 r0, L2 0:40 r1`.

`lwc/game101Lwc` is an early game status card that nothing uses now.

## Using the card in your own agent

1. Add the Apex action `GetEscalationDetails` to a subagent.
2. Set the action output to a displayable `c__escalationCard` complex data type.
3. On your web chat connection, tell the model to always show that output with the ES type message, and never describe the wait time in plain text.
4. Route the customer to a human through your own Omni-Channel flow after they confirm.
5. Split the request for a human over two subagents, as described below.

### The trick: two subagents

If the agent escalates on the first request for a human, the default escalation message is sent and the card never renders. So the demo agent uses two subagents for the same request:

1. The first request for a human goes to a subagent that only shows the card (`waiting_room` in the demo). After the card is shown, it sets a variable, `escalation_card_shown`, to true.
2. The card then asks for the escalation by itself. After a second, it sends "Connect me to a human agent." on the customer's behalf.
3. That second request goes to the subagent that escalates (`escalation` in the demo).

The router picks between the two with `available when` on the transitions:

```
go_to_waiting_room: @utils.transition to @subagent.waiting_room
    available when @variables.escalation_card_shown == False
go_to_escalation: @utils.transition to @subagent.escalation
    available when @variables.escalation_card_shown == True
```

## The demo agent

The agent lives in `aiAuthoringBundles/wismo`. It has a router, a waiting_room subagent that shows the card, an escalation subagent that hands over to a human, and two small subagents for off-topic and unclear questions. A variable, `escalation_card_shown`, sends the first request for a human to the card and the next one to the escalation. The connection `customer_web_client` routes the chat through the flow `escalate_to_human` into the queue.

Also stored here for the demo: `flows/escalate_to_human` and `queueRoutingConfigs/wismo`.

## What is not in this repo

These live in the org the demo was built in and are needed for the demo to work end to end.

- The queue `wismo_messages`.
- The messaging channel `wismo` and the embedded service config `wismo`.
- The Experience Cloud site `ESW_wismo_*` that hosts the web chat.
- The service rep permission set and presence status.
- Assignment of `Wismo_Chat_Guest_Access` to the site guest user.
- Assignment of `Wismo_Agent_Access` to the agent user named in the agent script.

## Setup

You need the Salesforce CLI and an org with Agentforce, Omni-Channel and Messaging for Web enabled. Create the queue `wismo_messages` first, because the flow refers to it.

```bash
npm install
sf org login web --alias wismo

F=force-app/main/default
sf project deploy start --target-org wismo \
  --source-dir $F/objects/MessagingSession/fields/Wait_Message__c.field-meta.xml \
  --source-dir $F/objects/MessagingSession/fields/Game_Result__c.field-meta.xml \
  --source-dir $F/classes \
  --source-dir $F/permissionsets \
  --source-dir $F/lwc \
  --source-dir $F/lightningTypes \
  --source-dir $F/flows \
  --source-dir $F/queueRoutingConfigs \
  --source-dir $F/aiAuthoringBundles/wismo
```

The other files under `objects/MessagingSession` belong to the demo org this was built in. Do not deploy them elsewhere.

Then, in the org:

1. Create the messaging channel and site, and point the channel at the agent.
2. Assign the two permission sets as described above.
3. Publish the site so it picks up the card and game changes.
4. Publish and activate the agent. Deploying the agent bundle only saves a draft. Live chats keep using the last published version.

## Development

```bash
npm run test:unit    # LWC Jest tests
npm run lint
npm run prettier
```

```bash
sf apex run test --target-org wismo --class-names GetEscalationDetailsTest --class-names EscalationControllerTest --class-names GameResultControllerTest --code-coverage --result-format human --wait 10
```

### Things to know

- Apex called from the site runs as the site guest user. The controllers read and write `MessagingSession` through small `without sharing` inner classes in system mode, because the guest cannot see those records.
- `Game_Result__c` holds 100 characters, so long scores are shortened.
- The card sometimes shows as plain text in chat, and a hard refresh fixes it. The cause is not confirmed. Two likely ones are the model choosing a plain text reply, and the browser failing to load or reusing an old copy of the card.

## Resources

- [Agent Script documentation](https://developer.salesforce.com/docs/ai/agentforce/guide/agent-script.html)
- [Salesforce CLI command reference](https://developer.salesforce.com/docs/atlas.en-us.sfdx_cli_reference.meta/sfdx_cli_reference/)
- [Lightning Web Components developer guide](https://developer.salesforce.com/docs/platform/lwc/guide)

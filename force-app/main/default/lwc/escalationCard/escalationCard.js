import { LightningElement, api } from 'lwc';
import getWaitMessage from '@salesforce/apex/EscalationController.getWaitMessage';

const POLL_INTERVAL_MS = 5000;
const GAME_NONE = 'none';
const GAME_PONG = 'pong';
const GAME_SNAKE = 'snake';
// Router sends this to the escalation subagent once the card has been shown
const CONNECT_UTTERANCE = 'Connect me to a human agent.';
const AUTO_CONNECT_DELAY_MS = 1000;
const AUTO_CONNECT_KEY_PREFIX = 'escalationCard.autoConnected.';

export default class EscalationCard extends LightningElement {
    // Set by the agent from EscalationDetails: { games: 'pong;snake', escalationTime, messagingSessionId }
    @api value;
    // Injected by Enhanced Chat v2 only; undefined in Agent Builder preview
    @api configuration;

    selectedGame = GAME_NONE;
    waitMessage;
    waitError;
    pollIntervalId;
    autoConnectTimeoutId;
    isSubmitting = false;

    get messagingSessionId() {
        return this.value?.messagingSessionId;
    }

    get messagingSessionIdText() {
        return this.messagingSessionId || 'not set';
    }

    // One button per game from EscalationDetails.games, a semicolon-separated string such as "pong;snake"
    get gameOptions() {
        return (this.value?.games ?? '')
            .split(';')
            .map((game) => game.trim())
            .filter((game) => game && game.toLowerCase() !== GAME_NONE)
            .map((game) => {
                const value = game.toLowerCase();
                const isSelected = value === this.selectedGame;
                return {
                    label: game.charAt(0).toUpperCase() + game.slice(1),
                    value,
                    variant: isSelected ? 'brand' : 'neutral',
                    ariaPressed: String(isSelected)
                };
            });
    }

    get hasGames() {
        return this.gameOptions.length > 0;
    }

    get waitText() {
        if (this.waitError) {
            return this.waitError;
        }
        if (this.waitMessage || this.value?.escalationTime) {
            return this.waitMessage || this.value.escalationTime;
        }
        // Without a session (e.g. Builder preview) there is no live wait time to load
        return this.messagingSessionId ? 'Checking wait time...' : 'Wait time is not available.';
    }

    get isPong() {
        return this.selectedGame === GAME_PONG;
    }

    get isSnake() {
        return this.selectedGame === GAME_SNAKE;
    }

    connectedCallback() {
        console.log('EscalationCard connectedCallback: messagingSessionId=', this.messagingSessionId);
        this.refreshWaitMessage();
        this.pollIntervalId = setInterval(() => this.refreshWaitMessage(), POLL_INTERVAL_MS);
        this.scheduleAutoConnect();
    }

    disconnectedCallback() {
        clearInterval(this.pollIntervalId);
        clearTimeout(this.autoConnectTimeoutId);
    }

    // Presses Connect once per session; the card re-mounts when chat history reloads,
    // so the session is remembered to avoid sending the message again
    scheduleAutoConnect() {
        const key = AUTO_CONNECT_KEY_PREFIX + (this.messagingSessionId ?? 'unknown');
        if (this.readFlag(key)) {
            return;
        }
        this.autoConnectTimeoutId = setTimeout(() => {
            this.writeFlag(key);
            this.handleConnect();
        }, AUTO_CONNECT_DELAY_MS);
    }

    readFlag(key) {
        try {
            return window.sessionStorage.getItem(key) === 'true';
        } catch (error) {
            return false;
        }
    }

    writeFlag(key) {
        try {
            window.sessionStorage.setItem(key, 'true');
        } catch (error) {
            // Storage blocked: auto-connect may repeat if the card re-mounts
        }
    }

    async refreshWaitMessage() {
        if (!this.messagingSessionId) {
            return;
        }
        try {
            this.waitMessage = await getWaitMessage({ messagingSessionId: this.messagingSessionId });
            this.waitError = undefined;
        } catch (error) {
            this.waitError = 'Wait time is currently unavailable.';
        }
    }

    // Posts the utterance as the user's message, which starts the agent's next turn
    async handleConnect() {
        this.isSubmitting = true;
        try {
            if (this.configuration?.util?.sendTextMessage) {
                await this.configuration.util.sendTextMessage(CONNECT_UTTERANCE);
            } else {
                // Not injected outside Enhanced Chat v2 (e.g. Agent Builder preview)
                console.warn('configuration.util.sendTextMessage is not available in this context.');
                this.isSubmitting = false;
            }
        } catch (error) {
            console.error('Failed to send message to chat:', error);
            this.isSubmitting = false;
        }
    }

    // Clicking the selected game again deselects it
    handleGameClick(event) {
        const game = event.currentTarget.dataset.game;
        this.selectedGame = this.selectedGame === game ? GAME_NONE : game;
        // Editor contract (lightning__AgentforceInput): report the value back to the host
        this.dispatchEvent(new CustomEvent('valuechange', { detail: { value: { ...this.value } } }));
    }
}

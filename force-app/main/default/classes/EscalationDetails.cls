/**
 * Data passed from the agent to the escalationCard LWC through a Lightning type renderer.
 */
public with sharing class EscalationDetails {
    @AuraEnabled
    @InvocableVariable(label='Games' description='Semicolon-separated games the customer can play while waiting, for example pong;snake')
    public String games;

    @AuraEnabled
    @InvocableVariable(label='Escalation Time' description='Wait time shown until the card loads the live value')
    public String escalationTime;

    @AuraEnabled
    @InvocableVariable(label='Messaging Session Id' description='MessagingSession Id the card uses to refresh the wait time')
    public String messagingSessionId;

    public EscalationDetails() {
        this.games = '';
    }

    public EscalationDetails(String games, String escalationTime, String messagingSessionId) {
        this.games = games ?? '';
        this.escalationTime = escalationTime;
        this.messagingSessionId = messagingSessionId;
    }
}

/**
 * Supplies live escalation data, such as the queue wait message, to the escalation LWC.
 */
public with sharing class EscalationController {
    /**
     * Returns the current wait message for a messaging session. Not cacheable: the LWC
     * polls this method and needs a fresh value on every call.
     * @param messagingSessionId Id of the MessagingSession for the current conversation
     * @return The session's Wait_Message__c, or null when the session is not found
     * @throws AuraHandledException When no Id is passed or the query fails
     * @example
     * String waitMessage = EscalationController.getWaitMessage(sessionId);
     */
    @AuraEnabled
    public static String getWaitMessage(Id messagingSessionId) {
        if (messagingSessionId == null) {
            throw newAuraException('A messaging session Id is required.');
        }
        try {
            return new WaitMessageReader().read(messagingSessionId);
        } catch (QueryException e) {
            throw newAuraException('The wait time could not be loaded.');
        }
    }

    /**
     * The chat site calls this as the site guest user, who has no sharing or object access to
     * MessagingSession. Without sharing and in system mode, this returns only Wait_Message__c
     * for the one session Id the caller already holds; no other fields or records are exposed.
     */
    private without sharing class WaitMessageReader {
        private String read(Id messagingSessionId) {
            List<MessagingSession> sessions = [
                SELECT Wait_Message__c
                FROM MessagingSession
                WHERE Id = :messagingSessionId
                WITH SYSTEM_MODE
                LIMIT 1
            ];
            return sessions.isEmpty() ? null : sessions[0].Wait_Message__c;
        }
    }

    private static AuraHandledException newAuraException(String message) {
        AuraHandledException auraException = new AuraHandledException(message);
        auraException.setMessage(message);
        return auraException;
    }
}

/**
 * Saves the escalation card game score to the customer's MessagingSession so service reps can see it.
 */
public with sharing class GameResultController {
    private static final Integer MAX_RESULT_LENGTH =
        Schema.SObjectType.MessagingSession.fields.Game_Result__c.getLength();

    /**
     * Writes the latest game score to MessagingSession.Game_Result__c.
     * @param messagingSessionId Id of the MessagingSession for the current conversation
     * @param result Score summary, truncated to the field length
     * @throws AuraHandledException When the Id is missing or not a MessagingSession, or the update fails
     * @example
     * GameResultController.saveGameResult(sessionId, 'Medium | Round 1 | Game 3/10 | You 2-1 CPU | Rounds 0-0');
     */
    @AuraEnabled
    public static void saveGameResult(Id messagingSessionId, String result) {
        if (messagingSessionId == null || messagingSessionId.getSObjectType() != MessagingSession.SObjectType) {
            throw newAuraException('A messaging session Id is required.');
        }
        try {
            new GameResultWriter().write(messagingSessionId, result?.abbreviate(MAX_RESULT_LENGTH));
        } catch (DmlException e) {
            throw newAuraException('The game result could not be saved.');
        }
    }

    /**
     * The chat site calls this as the site guest user, who has no sharing or edit access to
     * MessagingSession. Without sharing and in system mode, this writes only Game_Result__c on the
     * one session Id the caller already holds; no other fields or records are touched.
     */
    private without sharing class GameResultWriter {
        private void write(Id messagingSessionId, String result) {
            Database.update(
                new MessagingSession(Id = messagingSessionId, Game_Result__c = result),
                AccessLevel.SYSTEM_MODE
            );
        }
    }

    private static AuraHandledException newAuraException(String message) {
        AuraHandledException auraException = new AuraHandledException(message);
        auraException.setMessage(message);
        return auraException;
    }
}

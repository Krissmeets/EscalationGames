/**
 * Invocable action for the wismo agent: returns the details the escalationCard renders
 * while a customer waits for a live agent.
 */
public with sharing class GetEscalationDetails {
    private static final String AVAILABLE_GAMES = 'pong;snake';
    private static final String HUMAN_QUEUE_DEVELOPER_NAME = 'wismo_messages';
    private static final String WAITING_STATUS = 'Waiting';
    private static final Integer MAX_WAIT_MESSAGE_LENGTH = Schema.SObjectType.MessagingSession.fields.Wait_Message__c.getLength();

    /**
     * @param requests One request per conversation, each holding a MessagingSession Id
     * @return One response per request with the escalation details or an error
     * @example
     * List<GetEscalationDetails.EscalationResponse> responses = GetEscalationDetails.getDetails(requests);
     */
    @InvocableMethod(
        label='Get Escalation Details'
        description='Returns the current wait time and the games a customer can play while waiting for a live agent.'
    )
    public static List<EscalationResponse> getDetails(List<EscalationRequest> requests) {
        List<EscalationResponse> responses = new List<EscalationResponse>();
        if (requests == null || requests.isEmpty()) {
            return responses;
        }

        Map<Integer, Id> sessionIdsByIndex = new Map<Integer, Id>();
        Map<Integer, Exception> errorsByIndex = new Map<Integer, Exception>();
        for (Integer index = 0; index < requests.size(); index++) {
            try {
                sessionIdsByIndex.put(index, toSessionId(requests[index]?.messagingSessionId));
            } catch (StringException e) {
                errorsByIndex.put(index, e);
            }
        }

        Map<Id, MessagingSession> sessionsById;
        try {
            sessionsById = new Map<Id, MessagingSession>([
                SELECT Id, Wait_Message__c
                FROM MessagingSession
                WHERE Id IN :sessionIdsByIndex.values()
                WITH USER_MODE
            ]);
        } catch (QueryException e) {
            for (Integer index = 0; index < requests.size(); index++) {
                responses.add(failure(e));
            }
            return responses;
        }

        Map<Id, String> initializedMessages = new WaitMessageInitializer().initialize(sessionsById.values());

        for (Integer index = 0; index < requests.size(); index++) {
            if (errorsByIndex.containsKey(index)) {
                responses.add(failure(errorsByIndex.get(index)));
                continue;
            }
            Id sessionId = sessionIdsByIndex.get(index);
            String waitMessage = initializedMessages.get(sessionId) ?? sessionsById.get(sessionId)?.Wait_Message__c;
            responses.add(success(
                new EscalationDetails(AVAILABLE_GAMES, waitMessage, sessionId)
            ));
        }
        return responses;
    }

    private static EscalationResponse success(EscalationDetails details) {
        EscalationResponse response = new EscalationResponse();
        response.data = details;
        response.isSuccess = true;
        return response;
    }

    private static EscalationResponse failure(Exception error) {
        EscalationResponse response = new EscalationResponse();
        response.isSuccess = false;
        response.errorMessage = error.getMessage();
        response.errorType = error.getTypeName();
        return response;
    }

    /**
     * @param waitingCount Number of customers already waiting in the human queue
     * @return The text shown on the escalation card, e.g. "2 people are waiting ahead of you."
     */
    @TestVisible
    private static String buildWaitMessage(Integer waitingCount) {
        Integer count = waitingCount ?? 0;
        String message;
        if (count <= 0) {
            message = 'No one is waiting ahead of you.';
        } else if (count == 1) {
            message = '1 person is waiting ahead of you.';
        } else {
            message = count + ' people are waiting ahead of you.';
        }
        return message.abbreviate(MAX_WAIT_MESSAGE_LENGTH);
    }

    /**
     * Fills in Wait_Message__c with the number of waiting customers when it is still blank, so a
     * message set elsewhere is never overwritten. Without sharing because the agent user can
     * neither see other customers' sessions nor edit the field.
     */
    private without sharing class WaitMessageInitializer {
        private Map<Id, String> initialize(List<MessagingSession> sessions) {
            Map<Id, String> messagesBySessionId = new Map<Id, String>();
            List<MessagingSession> blankSessions = new List<MessagingSession>();
            for (MessagingSession session : sessions) {
                if (String.isBlank(session.Wait_Message__c)) {
                    blankSessions.add(session);
                }
            }
            if (blankSessions.isEmpty()) {
                return messagesBySessionId;
            }

            try {
                String message = buildWaitMessage(countWaitingCustomers());
                List<MessagingSession> updates = new List<MessagingSession>();
                for (MessagingSession session : blankSessions) {
                    messagesBySessionId.put(session.Id, message);
                    updates.add(new MessagingSession(Id = session.Id, Wait_Message__c = message));
                }
                // A failed save must not break the card: the message is still returned to the agent
                Database.update(updates, false, AccessLevel.SYSTEM_MODE);
            } catch (QueryException e) {
                messagesBySessionId.clear();
            }
            return messagesBySessionId;
        }

        private Integer countWaitingCustomers() {
            return [
                SELECT COUNT()
                FROM MessagingSession
                WHERE Status = :WAITING_STATUS
                AND OwnerId IN (SELECT Id FROM Group WHERE Type = 'Queue' AND DeveloperName = :HUMAN_QUEUE_DEVELOPER_NAME)
                WITH SYSTEM_MODE
            ];
        }
    }

    private static Id toSessionId(String messagingSessionId) {
        // No session (e.g. Builder preview or voice): the card still shows the games
        if (String.isBlank(messagingSessionId)) {
            return null;
        }
        Id sessionId = Id.valueOf(messagingSessionId);
        if (sessionId.getSObjectType() != MessagingSession.SObjectType) {
            throw new StringException('The Id is not a messaging session Id.');
        }
        return sessionId;
    }

    /**
     * Input passed from the agent to Apex.
     */
    public class EscalationRequest {
        @InvocableVariable(required=false label='Messaging Session Id' description='Id of the MessagingSession for the current conversation; when blank the card shows games without a live wait time')
        public String messagingSessionId;
    }

    /**
     * Output passed from Apex to the agent and the escalationCard Lightning type.
     */
    public class EscalationResponse {
        @InvocableVariable(label='Escalation Details' description='Wait time and games for the escalation card')
        public EscalationDetails data;

        @InvocableVariable(label='Is Success' description='True when the details were loaded')
        public Boolean isSuccess;

        @InvocableVariable(label='Error Message' description='Why the details could not be loaded')
        public String errorMessage;

        @InvocableVariable(label='Error Type' description='Type of the error that occurred')
        public String errorType;
    }
}

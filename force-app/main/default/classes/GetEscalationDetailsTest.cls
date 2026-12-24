@IsTest
private class GetEscalationDetailsTest {
    private static GetEscalationDetails.EscalationRequest buildRequest(String messagingSessionId) {
        GetEscalationDetails.EscalationRequest request = new GetEscalationDetails.EscalationRequest();
        request.messagingSessionId = messagingSessionId;
        return request;
    }

    @IsTest
    static void returnsGamesForUnknownSession() {
        String keyPrefix = MessagingSession.SObjectType.getDescribe(SObjectDescribeOptions.DEFERRED).getKeyPrefix();
        String unknownSessionId = keyPrefix + '000000000001';

        Test.startTest();
        List<GetEscalationDetails.EscalationResponse> responses = GetEscalationDetails.getDetails(
            new List<GetEscalationDetails.EscalationRequest>{ buildRequest(unknownSessionId) }
        );
        Test.stopTest();

        Assert.areEqual(1, responses.size(), 'Expected one response per request');
        Assert.isTrue(responses[0].isSuccess, 'Expected success for a well-formed Id');
        Assert.areEqual('pong;snake', responses[0].data.games, 'Unexpected games');
        Assert.isNull(responses[0].data.escalationTime, 'Expected no wait time for an unknown session');
        Assert.areEqual(Id.valueOf(unknownSessionId), Id.valueOf(responses[0].data.messagingSessionId), 'Session Id should be passed through');
    }

    @IsTest
    static void returnsErrorsForInvalidIds() {
        String accountId = Account.SObjectType.getDescribe(SObjectDescribeOptions.DEFERRED).getKeyPrefix() + '000000000001';

        Test.startTest();
        List<GetEscalationDetails.EscalationResponse> responses = GetEscalationDetails.getDetails(
            new List<GetEscalationDetails.EscalationRequest>{ buildRequest('not-an-id'), buildRequest(accountId) }
        );
        Test.stopTest();

        Assert.areEqual(2, responses.size(), 'Expected one response per request');
        for (GetEscalationDetails.EscalationResponse response : responses) {
            Assert.isFalse(response.isSuccess, 'Expected failure for an invalid Id');
            Assert.isNotNull(response.errorMessage, 'Expected an error message');
            Assert.isNull(response.data, 'Expected no details on failure');
        }
    }

    @IsTest
    static void returnsGamesWithoutSessionId() {
        Test.startTest();
        List<GetEscalationDetails.EscalationResponse> responses = GetEscalationDetails.getDetails(
            new List<GetEscalationDetails.EscalationRequest>{ buildRequest(''), buildRequest(null) }
        );
        Test.stopTest();

        Assert.areEqual(2, responses.size(), 'Expected one response per request');
        for (GetEscalationDetails.EscalationResponse response : responses) {
            Assert.isTrue(response.isSuccess, 'A missing session Id should still return the card');
            Assert.areEqual('pong;snake', response.data.games, 'Unexpected games');
            Assert.isNull(response.data.messagingSessionId, 'Expected no session Id');
            Assert.isNull(response.data.escalationTime, 'Expected no wait time without a session');
        }
    }

    @IsTest
    static void returnsEmptyListForNoRequests() {
        Test.startTest();
        List<GetEscalationDetails.EscalationResponse> responses = GetEscalationDetails.getDetails(null);
        Test.stopTest();

        Assert.isTrue(responses.isEmpty(), 'Expected no responses');
    }

    @IsTest
    static void buildsMessageForNoOneWaiting() {
        Assert.areEqual('No one is waiting ahead of you.', GetEscalationDetails.buildWaitMessage(0), 'Unexpected message for zero');
        Assert.areEqual('No one is waiting ahead of you.', GetEscalationDetails.buildWaitMessage(null), 'Unexpected message for null');
    }

    @IsTest
    static void buildsMessageForOnePersonWaiting() {
        Assert.areEqual('1 person is waiting ahead of you.', GetEscalationDetails.buildWaitMessage(1), 'Unexpected message for one');
    }

    @IsTest
    static void buildsMessageForSeveralPeopleWaiting() {
        Assert.areEqual('7 people are waiting ahead of you.', GetEscalationDetails.buildWaitMessage(7), 'Unexpected message for several');
    }
}

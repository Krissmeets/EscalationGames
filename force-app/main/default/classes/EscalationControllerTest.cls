@IsTest
private class EscalationControllerTest {
    @IsTest
    static void getWaitMessageRequiresSessionId() {
        try {
            Test.startTest();
            EscalationController.getWaitMessage(null);
            Test.stopTest();
            Assert.fail('Expected an AuraHandledException for a null Id');
        } catch (AuraHandledException e) {
            Assert.areEqual('A messaging session Id is required.', e.getMessage(), 'Unexpected error message');
        }
    }

    @IsTest
    static void getWaitMessageReturnsNullForUnknownSession() {
        String keyPrefix = MessagingSession.SObjectType.getDescribe(SObjectDescribeOptions.DEFERRED).getKeyPrefix();
        Id unknownSessionId = Id.valueOf(keyPrefix + '000000000001');

        Test.startTest();
        String waitMessage = EscalationController.getWaitMessage(unknownSessionId);
        Test.stopTest();

        Assert.isNull(waitMessage, 'Expected no wait message for an unknown session');
    }
}

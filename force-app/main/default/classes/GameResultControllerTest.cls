@IsTest
private class GameResultControllerTest {
    private static final String RESULT = 'Hard | Round 2 | Game 10/10 | You 6-4 CPU | Rounds 2-0';

    @IsTest
    static void shouldThrowRequiredError_WhenSessionIdIsNull() {
        Test.startTest();
        try {
            GameResultController.saveGameResult(null, RESULT);
            Assert.fail('Expected an AuraHandledException for a null Id');
        } catch (AuraHandledException e) {
            Assert.areEqual('A messaging session Id is required.', e.getMessage(), 'Unexpected error message');
        }
        Test.stopTest();
    }

    @IsTest
    static void shouldThrowRequiredError_WhenIdIsNotAMessagingSession() {
        String accountPrefix = Account.SObjectType.getDescribe(SObjectDescribeOptions.DEFERRED).getKeyPrefix();
        Id accountId = Id.valueOf(accountPrefix + '000000000001');

        Test.startTest();
        try {
            GameResultController.saveGameResult(accountId, RESULT);
            Assert.fail('Expected an AuraHandledException for a non-MessagingSession Id');
        } catch (AuraHandledException e) {
            Assert.areEqual('A messaging session Id is required.', e.getMessage(), 'Unexpected error message');
        }
        Test.stopTest();
    }

    @IsTest
    static void shouldThrowSaveError_WhenSessionDoesNotExist() {
        String sessionPrefix = MessagingSession.SObjectType.getDescribe(SObjectDescribeOptions.DEFERRED).getKeyPrefix();
        Id unknownSessionId = Id.valueOf(sessionPrefix + '000000000001');

        Test.startTest();
        try {
            GameResultController.saveGameResult(unknownSessionId, RESULT);
            Assert.fail('Expected an AuraHandledException for an unknown session');
        } catch (AuraHandledException e) {
            Assert.areEqual('The game result could not be saved.', e.getMessage(), 'Unexpected error message');
        }
        Test.stopTest();
    }
}

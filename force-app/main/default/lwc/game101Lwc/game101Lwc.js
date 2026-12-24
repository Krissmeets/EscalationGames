import { LightningElement, api } from 'lwc';

export default class Game101Lwc extends LightningElement {

    @api value;

    get gameName() {
        return this.value?.name || 'No game name provided';
    }

    get gameStatus() {
        return this.value?.status || 'No game status provided';
    }
}
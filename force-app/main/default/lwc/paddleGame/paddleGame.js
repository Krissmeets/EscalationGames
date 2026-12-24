import { LightningElement, api } from 'lwc';
import saveGameResult from '@salesforce/apex/GameResultController.saveGameResult';

// Court and piece sizes, in canvas pixels
const WIDTH = 300;
const HEIGHT = 200;
const PADDLE_WIDTH = 6;
const PADDLE_HEIGHT = 36;
const PADDLE_MARGIN = 8;
const BALL_SIZE = 6;
const PLAYER_SPEED = 4;

const GAMES_PER_ROUND = 10;
const SERVE_DELAY_MS = 700;
const MAX_BOUNCE_ANGLE = Math.PI / 3;
const SPEED_UP_PER_HIT = 1.05;
const MAX_SPEED_FACTOR = 1.8;
// One frame at 60 fps; speeds are in pixels per frame and scaled by real elapsed time
const FRAME_MS = 1000 / 60;

// cpuMiss is how far, in pixels, the computer may misjudge where the ball arrives
const DIFFICULTIES = {
    easy: { label: 'Easy', ballSpeed: 2.2, cpuSpeed: 1.8, cpuMiss: 16 },
    medium: { label: 'Medium', ballSpeed: 3, cpuSpeed: 2.7, cpuMiss: 9 },
    hard: { label: 'Hard', ballSpeed: 3.8, cpuSpeed: 3.7, cpuMiss: 3 }
};

const COLORS = {
    court: '#f3f3f3',
    line: '#c9c9c9',
    player: '#0176d3',
    cpu: '#dd7a01',
    ball: '#181818'
};

export default class PaddleGame extends LightningElement {
    @api messagingSessionId;

    difficulty = 'medium';
    isPlaying = false;
    isRoundOver = false;
    round = 1;
    gamesPlayed = 0;
    playerScore = 0;
    cpuScore = 0;
    playerRounds = 0;
    cpuRounds = 0;
    statusMessage = 'Pick a difficulty and press Start. Move with the up and down arrow keys, or the buttons on a touch screen.';
    saveError;

    // Positions are not used in the template, so changing them each frame does not re-render
    playerY = (HEIGHT - PADDLE_HEIGHT) / 2;
    cpuY = (HEIGHT - PADDLE_HEIGHT) / 2;
    ballX = 0;
    ballY = 0;
    ballVX = 0;
    ballVY = 0;
    ballSpeed = 0;
    cpuAimOffset = 0;
    serveAt = 0;
    lastFrameTime;
    frameId;
    keys = { up: false, down: false };
    // On-screen buttons are tracked apart from the keys so losing keyboard focus does not release them
    pad = { up: false, down: false };

    get difficultyOptions() {
        return Object.entries(DIFFICULTIES).map(([value, setting]) => ({ label: setting.label, value }));
    }

    get settings() {
        return DIFFICULTIES[this.difficulty];
    }

    get showStartButton() {
        return !this.isPlaying;
    }

    get startLabel() {
        return this.isRoundOver ? 'Next round' : 'Start';
    }

    get gameNumber() {
        return Math.min(this.gamesPlayed + 1, GAMES_PER_ROUND);
    }

    get gamesPerRound() {
        return GAMES_PER_ROUND;
    }

    renderedCallback() {
        if (!this.isPlaying) {
            this.draw();
        }
    }

    disconnectedCallback() {
        this.stopLoop();
    }

    handleDifficultyChange(event) {
        this.difficulty = event.detail.value;
    }

    handleStart() {
        if (this.isRoundOver) {
            this.round += 1;
            this.gamesPlayed = 0;
            this.playerScore = 0;
            this.cpuScore = 0;
            this.isRoundOver = false;
        }
        this.isPlaying = true;
        this.statusMessage = `Round ${this.round}: first of ${GAMES_PER_ROUND} games. Good luck!`;
        this.serve(Math.random() < 0.5 ? -1 : 1);
        this.refs.court.focus();
        this.lastFrameTime = undefined;
        this.frameId = requestAnimationFrame((time) => this.tick(time));
    }

    handleKeyDown(event) {
        if (this.setKey(event.key, true)) {
            // Stop the arrow keys from scrolling the chat window
            event.preventDefault();
        }
    }

    handleKeyUp(event) {
        if (this.setKey(event.key, false)) {
            event.preventDefault();
        }
    }

    handleBlur() {
        this.keys = { up: false, down: false };
    }

    // On-screen buttons for touch devices: held down like an arrow key
    handlePadDown(event) {
        event.preventDefault();
        // Keeps the release event on the button even when the finger slides off it
        event.currentTarget.setPointerCapture?.(event.pointerId);
        this.pad[event.currentTarget.dataset.direction] = true;
    }

    handlePadUp(event) {
        this.pad[event.currentTarget.dataset.direction] = false;
    }

    // A long press would otherwise open the browser's context menu
    handleContextMenu(event) {
        event.preventDefault();
    }

    setKey(key, isPressed) {
        if (key === 'ArrowUp') {
            this.keys.up = isPressed;
            return true;
        }
        if (key === 'ArrowDown') {
            this.keys.down = isPressed;
            return true;
        }
        return false;
    }

    tick(time) {
        const elapsed = this.lastFrameTime === undefined ? FRAME_MS : time - this.lastFrameTime;
        this.lastFrameTime = time;
        // Cap the step so a background tab does not make the ball jump through a paddle
        this.step(Math.min(elapsed / FRAME_MS, 3), time);
        this.draw();
        if (this.isPlaying) {
            this.frameId = requestAnimationFrame((nextTime) => this.tick(nextTime));
        }
    }

    step(dt, time) {
        this.movePlayer(dt);
        this.moveCpu(dt);
        if (time < this.serveAt) {
            return;
        }
        this.moveBall(dt);
    }

    movePlayer(dt) {
        if (this.keys.up || this.pad.up) {
            this.playerY -= PLAYER_SPEED * dt;
        }
        if (this.keys.down || this.pad.down) {
            this.playerY += PLAYER_SPEED * dt;
        }
        this.playerY = clampPaddle(this.playerY);
    }

    moveCpu(dt) {
        // Follow the ball while it comes toward the computer, otherwise drift back to the middle
        const target =
            this.ballVX > 0 ? this.ballY + BALL_SIZE / 2 + this.cpuAimOffset : HEIGHT / 2;
        const center = this.cpuY + PADDLE_HEIGHT / 2;
        const maxMove = this.settings.cpuSpeed * dt;
        this.cpuY = clampPaddle(this.cpuY + Math.max(-maxMove, Math.min(maxMove, target - center)));
    }

    moveBall(dt) {
        this.ballX += this.ballVX * dt;
        this.ballY += this.ballVY * dt;

        if (this.ballY <= 0) {
            this.ballY = 0;
            this.ballVY = Math.abs(this.ballVY);
        } else if (this.ballY + BALL_SIZE >= HEIGHT) {
            this.ballY = HEIGHT - BALL_SIZE;
            this.ballVY = -Math.abs(this.ballVY);
        }

        const playerFace = PADDLE_MARGIN + PADDLE_WIDTH;
        const cpuFace = WIDTH - PADDLE_MARGIN - PADDLE_WIDTH;
        if (this.ballVX < 0 && this.ballX <= playerFace && this.ballX + BALL_SIZE >= PADDLE_MARGIN && this.overlaps(this.playerY)) {
            this.bounce(this.playerY, 1);
        } else if (this.ballVX > 0 && this.ballX + BALL_SIZE >= cpuFace && this.ballX <= WIDTH - PADDLE_MARGIN && this.overlaps(this.cpuY)) {
            this.bounce(this.cpuY, -1);
        }

        if (this.ballX + BALL_SIZE < 0) {
            this.scorePoint(false);
        } else if (this.ballX > WIDTH) {
            this.scorePoint(true);
        }
    }

    overlaps(paddleY) {
        return this.ballY + BALL_SIZE >= paddleY && this.ballY <= paddleY + PADDLE_HEIGHT;
    }

    // Where the ball hits the paddle sets the return angle: the edges send it off more steeply
    bounce(paddleY, direction) {
        const offset = (this.ballY + BALL_SIZE / 2 - (paddleY + PADDLE_HEIGHT / 2)) / (PADDLE_HEIGHT / 2);
        const angle = Math.max(-1, Math.min(1, offset)) * MAX_BOUNCE_ANGLE;
        this.ballSpeed = Math.min(this.ballSpeed * SPEED_UP_PER_HIT, this.settings.ballSpeed * MAX_SPEED_FACTOR);
        this.ballVX = direction * this.ballSpeed * Math.cos(angle);
        this.ballVY = this.ballSpeed * Math.sin(angle);
        this.ballX = direction > 0 ? PADDLE_MARGIN + PADDLE_WIDTH : WIDTH - PADDLE_MARGIN - PADDLE_WIDTH - BALL_SIZE;
        if (direction < 0) {
            return;
        }
        // Each return toward the computer gets a new misjudgement within the difficulty's range
        this.cpuAimOffset = (Math.random() * 2 - 1) * this.settings.cpuMiss * 2;
    }

    // The ball is served toward whoever lost the last point
    serve(direction) {
        this.ballX = (WIDTH - BALL_SIZE) / 2;
        this.ballY = (HEIGHT - BALL_SIZE) / 2;
        this.ballSpeed = this.settings.ballSpeed;
        const angle = (Math.random() * 2 - 1) * (Math.PI / 6);
        this.ballVX = direction * this.ballSpeed * Math.cos(angle);
        this.ballVY = this.ballSpeed * Math.sin(angle);
        this.cpuAimOffset = (Math.random() * 2 - 1) * this.settings.cpuMiss * 2;
        this.serveAt = performance.now() + SERVE_DELAY_MS;
    }

    scorePoint(playerWon) {
        if (playerWon) {
            this.playerScore += 1;
        } else {
            this.cpuScore += 1;
        }
        this.gamesPlayed += 1;

        if (this.gamesPlayed >= GAMES_PER_ROUND) {
            this.finishRound();
        } else {
            this.statusMessage = playerWon ? 'Point to you!' : 'Point to the computer.';
            this.serve(playerWon ? 1 : -1);
        }
        this.saveResult();
    }

    finishRound() {
        this.stopLoop();
        this.isPlaying = false;
        this.isRoundOver = true;
        if (this.playerScore > this.cpuScore) {
            this.playerRounds += 1;
            this.statusMessage = `You won round ${this.round} ${this.playerScore}-${this.cpuScore}!`;
        } else if (this.cpuScore > this.playerScore) {
            this.cpuRounds += 1;
            this.statusMessage = `The computer won round ${this.round} ${this.cpuScore}-${this.playerScore}.`;
        } else {
            this.statusMessage = `Round ${this.round} is a draw, ${this.playerScore}-${this.cpuScore}.`;
        }
    }

    // Keeps the latest score on the MessagingSession so the service rep can see it
    async saveResult() {
        if (!this.messagingSessionId) {
            return;
        }
        const result =
            `pong: ${this.settings.label} | Round ${this.round} | Game ${this.gamesPlayed}/${GAMES_PER_ROUND}` +
            ` | You ${this.playerScore}-${this.cpuScore} CPU | Rounds ${this.playerRounds}-${this.cpuRounds}`;
        try {
            await saveGameResult({ messagingSessionId: this.messagingSessionId, result });
            this.saveError = undefined;
        } catch (error) {
            this.saveError = 'Your score could not be saved.';
        }
    }

    stopLoop() {
        if (this.frameId) {
            cancelAnimationFrame(this.frameId);
            this.frameId = undefined;
        }
    }

    draw() {
        const canvas = this.refs?.canvas;
        const context = canvas?.getContext('2d');
        if (!context) {
            return;
        }
        context.fillStyle = COLORS.court;
        context.fillRect(0, 0, WIDTH, HEIGHT);

        context.strokeStyle = COLORS.line;
        context.setLineDash([6, 6]);
        context.beginPath();
        context.moveTo(WIDTH / 2, 0);
        context.lineTo(WIDTH / 2, HEIGHT);
        context.stroke();
        context.setLineDash([]);

        context.fillStyle = COLORS.player;
        context.fillRect(PADDLE_MARGIN, this.playerY, PADDLE_WIDTH, PADDLE_HEIGHT);
        context.fillStyle = COLORS.cpu;
        context.fillRect(WIDTH - PADDLE_MARGIN - PADDLE_WIDTH, this.cpuY, PADDLE_WIDTH, PADDLE_HEIGHT);

        if (this.isPlaying) {
            context.fillStyle = COLORS.ball;
            context.beginPath();
            context.arc(this.ballX + BALL_SIZE / 2, this.ballY + BALL_SIZE / 2, BALL_SIZE / 2, 0, Math.PI * 2);
            context.fill();
        }
    }
}

function clampPaddle(y) {
    return Math.max(0, Math.min(HEIGHT - PADDLE_HEIGHT, y));
}

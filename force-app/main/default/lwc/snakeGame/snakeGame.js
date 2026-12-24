import { LightningElement, api } from 'lwc';
import saveGameResult from '@salesforce/apex/GameResultController.saveGameResult';

// The court is a grid of COLS x ROWS cells, each CELL canvas pixels wide
const COLS = 30;
const ROWS = 20;
const CELL = 10;
const START = { x: 5, y: 3 };
const START_LENGTH = 3;
const GROW_PER_FOOD = 2;
// At most this many turns are remembered ahead, so quick key presses are not lost
const MAX_QUEUED_TURNS = 2;
// Longest gap counted between frames, so a stalled tab does not add a big jump in time
const MAX_FRAME_MS = 250;

const DIRECTIONS = {
    ArrowUp: { x: 0, y: -1 },
    ArrowDown: { x: 0, y: 1 },
    ArrowLeft: { x: -1, y: 0 },
    ArrowRight: { x: 1, y: 0 }
};

// Each level adds walls inside the border, needs more food and moves faster
const LEVELS = [
    { name: 'Open field', foodToClear: 5, stepMs: 150, walls: [] },
    { name: 'The bar', foodToClear: 6, stepMs: 135, walls: hLine(10, 8, 21) },
    {
        name: 'Four blocks',
        foodToClear: 7,
        stepMs: 120,
        walls: [...block(6, 6, 3, 3), ...block(21, 6, 3, 3), ...block(6, 12, 3, 3), ...block(21, 12, 3, 3)]
    },
    {
        name: 'Crossroads',
        foodToClear: 8,
        stepMs: 105,
        walls: [...vLine(15, 4, 8), ...vLine(15, 12, 16), ...hLine(10, 5, 12), ...hLine(10, 18, 25)]
    },
    {
        name: 'The maze',
        foodToClear: 10,
        stepMs: 90,
        walls: [...hLine(6, 1, 20), ...hLine(13, 9, 28), ...vLine(24, 1, 4), ...block(12, 9, 6, 2)]
    }
];

const COLORS = {
    court: '#352879',
    wall: '#7869c4',
    snake: '#9ae29b',
    head: '#5cab5e',
    food: '#e06d5f',
    crash: '#ffffff'
};

export default class SnakeGame extends LightningElement {
    @api messagingSessionId;

    // ready | playing | paused | dead | cleared | finished
    status = 'ready';
    levelIndex = 0;
    eaten = 0;
    levelSeconds = 0;
    retries = 0;
    statusMessage = 'Press Start, then steer with the arrow keys or the on-screen buttons. Eat the red food and avoid the walls and your own tail.';
    saveError;

    // Time and retries per level reached, for the saved score
    levelStats = [];
    // Game state that only the canvas uses, so changing it does not re-render the template
    snake = [];
    direction = DIRECTIONS.ArrowRight;
    turnQueue = [];
    pendingGrowth = 0;
    food;
    walls = new Set();
    crashCell;
    stepAccumulator = 0;
    lastFrameTime;
    frameId;

    get levelNumber() {
        return this.levelIndex + 1;
    }

    get levelCount() {
        return LEVELS.length;
    }

    get level() {
        return LEVELS[this.levelIndex];
    }

    get levelName() {
        return this.level.name;
    }

    get foodToClear() {
        return this.level.foodToClear;
    }

    get timeText() {
        return formatTime(this.levelSeconds * 1000);
    }

    get isPlaying() {
        return this.status === 'playing';
    }

    get showButton() {
        return !this.isPlaying;
    }

    get buttonLabel() {
        switch (this.status) {
            case 'paused':
                return 'Resume';
            case 'dead':
                return 'Retry';
            case 'cleared':
                return 'Next level';
            case 'finished':
                return 'Play again';
            default:
                return 'Start';
        }
    }

    connectedCallback() {
        this.prepareLevel();
    }

    renderedCallback() {
        if (!this.isPlaying) {
            this.draw();
        }
    }

    disconnectedCallback() {
        this.stopLoop();
    }

    handleButton() {
        if (this.status === 'paused') {
            this.resume();
            return;
        }
        if (this.status === 'finished') {
            this.levelIndex = 0;
            this.levelStats = [];
        } else if (this.status === 'cleared') {
            this.levelIndex += 1;
        }
        this.prepareLevel();
        this.statusMessage = `Level ${this.levelNumber}: eat ${this.foodToClear} pieces of food to clear it.`;
        this.resume();
    }

    handleKeyDown(event) {
        const turn = DIRECTIONS[event.key];
        if (!turn) {
            return;
        }
        // Stop the arrow keys from scrolling the chat window
        event.preventDefault();
        this.queueTurn(turn);
    }

    // On-screen buttons for touch devices: same turns as the arrow keys
    handlePadPress(event) {
        event.preventDefault();
        this.queueTurn(DIRECTIONS[event.currentTarget.dataset.key]);
    }

    // A long press would otherwise open the browser's context menu
    handleContextMenu(event) {
        event.preventDefault();
    }

    queueTurn(turn) {
        if (!this.isPlaying) {
            return;
        }
        const lastDirection = this.turnQueue[this.turnQueue.length - 1] ?? this.direction;
        const isSameOrReverse = turn === lastDirection || (turn.x === -lastDirection.x && turn.y === -lastDirection.y);
        if (!isSameOrReverse && this.turnQueue.length < MAX_QUEUED_TURNS) {
            this.turnQueue.push(turn);
        }
    }

    // Pausing is explicit, so a stray click or a finger leaving the court does not stop the game
    handlePause() {
        if (this.isPlaying) {
            this.stopLoop();
            this.status = 'paused';
            this.statusMessage = 'Paused. Press Resume to carry on.';
        }
    }

    prepareLevel() {
        if (!this.levelStats[this.levelIndex]) {
            this.levelStats[this.levelIndex] = { timeMs: 0, retries: 0 };
        }
        const stats = this.levelStats[this.levelIndex];
        this.retries = stats.retries;
        this.levelSeconds = Math.floor(stats.timeMs / 1000);
        this.walls = buildWalls(this.level.walls);
        this.snake = Array.from({ length: START_LENGTH }, (_, i) => ({ x: START.x - i, y: START.y }));
        this.direction = DIRECTIONS.ArrowRight;
        this.turnQueue = [];
        this.pendingGrowth = 0;
        this.eaten = 0;
        this.crashCell = undefined;
        this.placeFood();
        this.status = 'ready';
    }

    resume() {
        this.status = 'playing';
        this.refs.court.focus();
        this.stepAccumulator = 0;
        this.lastFrameTime = undefined;
        this.frameId = requestAnimationFrame((time) => this.tick(time));
    }

    tick(time) {
        const elapsed = this.lastFrameTime === undefined ? 0 : Math.min(time - this.lastFrameTime, MAX_FRAME_MS);
        this.lastFrameTime = time;
        const stats = this.levelStats[this.levelIndex];
        stats.timeMs += elapsed;
        const seconds = Math.floor(stats.timeMs / 1000);
        if (seconds !== this.levelSeconds) {
            this.levelSeconds = seconds;
        }

        this.stepAccumulator += elapsed;
        while (this.isPlaying && this.stepAccumulator >= this.level.stepMs) {
            this.stepAccumulator -= this.level.stepMs;
            this.step();
        }
        this.draw();
        if (this.isPlaying) {
            this.frameId = requestAnimationFrame((nextTime) => this.tick(nextTime));
        }
    }

    step() {
        this.direction = this.turnQueue.shift() ?? this.direction;
        const head = this.snake[0];
        const next = { x: head.x + this.direction.x, y: head.y + this.direction.y };

        // The tail moves out of the way this step unless the snake is still growing
        const body = this.pendingGrowth > 0 ? this.snake : this.snake.slice(0, -1);
        if (this.walls.has(cellKey(next)) || body.some((part) => part.x === next.x && part.y === next.y)) {
            this.crash(next);
            return;
        }

        this.snake.unshift(next);
        if (this.pendingGrowth > 0) {
            this.pendingGrowth -= 1;
        } else {
            this.snake.pop();
        }

        if (next.x === this.food.x && next.y === this.food.y) {
            this.eatFood();
        }
    }

    eatFood() {
        this.eaten += 1;
        this.pendingGrowth += GROW_PER_FOOD;
        if (this.eaten >= this.foodToClear) {
            this.clearLevel();
        } else {
            this.placeFood();
        }
    }

    crash(cell) {
        this.stopLoop();
        this.crashCell = cell;
        this.status = 'dead';
        const stats = this.levelStats[this.levelIndex];
        stats.retries += 1;
        this.retries = stats.retries;
        this.statusMessage = `Crash! Press Retry to play level ${this.levelNumber} again. You have unlimited retries.`;
        this.saveResult();
    }

    clearLevel() {
        this.stopLoop();
        this.food = undefined;
        const stats = this.levelStats[this.levelIndex];
        const summary = `in ${formatTime(stats.timeMs)} with ${stats.retries} ${stats.retries === 1 ? 'retry' : 'retries'}`;
        if (this.levelIndex === LEVELS.length - 1) {
            this.status = 'finished';
            this.statusMessage = `You cleared all ${LEVELS.length} levels! The last one took ${summary}.`;
        } else {
            this.status = 'cleared';
            this.statusMessage = `Level ${this.levelNumber} cleared ${summary}. Ready for level ${this.levelNumber + 1}?`;
        }
        this.saveResult();
    }

    placeFood() {
        const taken = new Set(this.snake.map(cellKey));
        const freeCells = [];
        for (let y = 0; y < ROWS; y++) {
            for (let x = 0; x < COLS; x++) {
                const key = cellKey({ x, y });
                if (!this.walls.has(key) && !taken.has(key)) {
                    freeCells.push({ x, y });
                }
            }
        }
        this.food = freeCells[Math.floor(Math.random() * freeCells.length)];
    }

    // Keeps the latest score on the MessagingSession so the service rep can see it
    async saveResult() {
        if (!this.messagingSessionId) {
            return;
        }
        const reached = this.status === 'finished' ? `All ${LEVELS.length} levels done` : `Level ${this.levelNumber}`;
        const perLevel = this.levelStats
            .map((stats, index) => `L${index + 1} ${formatTime(stats.timeMs)} r${stats.retries}`)
            .join(', ');
        const result = `snake: ${reached} | ${perLevel}`;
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
        const context = this.refs?.canvas?.getContext('2d');
        if (!context) {
            return;
        }
        context.fillStyle = COLORS.court;
        context.fillRect(0, 0, COLS * CELL, ROWS * CELL);

        context.fillStyle = COLORS.wall;
        this.walls.forEach((key) => fillCell(context, key % COLS, Math.floor(key / COLS)));

        if (this.food) {
            context.fillStyle = COLORS.food;
            context.beginPath();
            context.arc(this.food.x * CELL + CELL / 2, this.food.y * CELL + CELL / 2, CELL / 2 - 1, 0, Math.PI * 2);
            context.fill();
        }

        this.snake.forEach((part, index) => {
            context.fillStyle = index === 0 ? COLORS.head : COLORS.snake;
            fillCell(context, part.x, part.y);
        });

        if (this.crashCell) {
            context.strokeStyle = COLORS.crash;
            context.lineWidth = 2;
            context.strokeRect(this.crashCell.x * CELL, this.crashCell.y * CELL, CELL, CELL);
        }
    }
}

function cellKey(cell) {
    return cell.y * COLS + cell.x;
}

// The border is always a wall; each level adds its own walls inside it
function buildWalls(levelWalls) {
    const walls = new Set(levelWalls.map(cellKey));
    for (let x = 0; x < COLS; x++) {
        walls.add(cellKey({ x, y: 0 }));
        walls.add(cellKey({ x, y: ROWS - 1 }));
    }
    for (let y = 0; y < ROWS; y++) {
        walls.add(cellKey({ x: 0, y }));
        walls.add(cellKey({ x: COLS - 1, y }));
    }
    return walls;
}

function hLine(y, fromX, toX) {
    return Array.from({ length: toX - fromX + 1 }, (_, i) => ({ x: fromX + i, y }));
}

function vLine(x, fromY, toY) {
    return Array.from({ length: toY - fromY + 1 }, (_, i) => ({ x, y: fromY + i }));
}

function block(x, y, width, height) {
    return Array.from({ length: height }, (_, row) => hLine(y + row, x, x + width - 1)).flat();
}

function fillCell(context, x, y) {
    context.fillRect(x * CELL + 1, y * CELL + 1, CELL - 2, CELL - 2);
}

function formatTime(ms) {
    const totalSeconds = Math.floor(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = String(totalSeconds % 60).padStart(2, '0');
    return `${minutes}:${seconds}`;
}

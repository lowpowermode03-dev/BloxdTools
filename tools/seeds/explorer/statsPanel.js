(function ($00, $01) { // global, factory
    typeof exports === 'object' && typeof module !== 'undefined' ? module.exports = $01() :
    typeof define === 'function' && define.amd ? define($01) :
    ($00.StatsPanel = $01());
}(this, (function () { 'use strict';

/**
 * @author mrdoob / http://mrdoob.com/
 * @author Joe Lea (for modifications)
 * Refactored by Gemini to be a fully custom panel system.
 *
 * MINIFIED VERSION: Internal variables and functions have been renamed 
 * to short identifiers like $00, $01, etc., to reduce file size and obfuscate logic.
 * The public API (StatsPanel, .addPanel, .updateValue, etc.) remains unchanged.
 */

var StatsPanel = function () {

    this.mode = 0;
    this.panels = {}; 

    this.container = document.createElement('div');
    
    this.container.style.position = 'fixed';
    this.container.style.left = '0';
    this.container.style.cursor = 'pointer';
    this.container.style.opacity = '0.9';
    this.container.style.margin = '5px';
    this.container.style.top = StatsPanel.nextTopPosition + 'px';
    StatsPanel.nextTopPosition += 48; 

    this.container.style.zIndex = StatsPanel.nextZIndex++;

    this.dom = this.container;

    this.container.addEventListener('click', ($02) => { // event
        $02.preventDefault();
        this.showPanel(++this.mode % this.container.children.length);
    }, false);
};

StatsPanel.nextZIndex = 10000;
StatsPanel.nextTopPosition = 0;

StatsPanel.prototype = {

    constructor: StatsPanel,

    addPanel: function (id, name, fg, bg) {
        if (this.panels[id]) {
            console.warn('StatsPanel: Ein Panel mit der ID "' + id + '" existiert bereits.');
            return;
        }

        var $03 = new StatsPanel.Panel(name, fg, bg); // panel
        this.panels[id] = $03;
        this.container.appendChild($03.dom);

        if (this.container.children.length === 1) {
            this.showPanel(0);
        }

        return $03;
    },

    showPanel: function (id) {
        for (var $04 = 0; $04 < this.container.children.length; $04++) { // i
            this.container.children[$04].style.display = $04 === id ? 'block' : 'none';
        }
        this.mode = id;
    },

    updateValue: function (id, value, maxValue) {
        var $05 = this.panels[id]; // panel
        if ($05) {
            $05.update(value, maxValue || 255);
        } else {
            console.warn('StatsPanel: Kein Panel mit der ID "' + id + '" gefunden.');
        }
    },

    startRender: function() {
        document.body.appendChild(this.container);
        this.showPanel(this.mode);
    },

    addEventListener: function (eventTypes, listener, useCapture = false) {
        if (!eventTypes || typeof listener !== 'function') {
            console.error('StatsPanel: Ungültige Argumente für addEventListener. Erwartet: eventTypes (string), listener (function).');
            return;
        }

        const $06 = eventTypes.split('|').map($08 => { // types, type
            const $07 = $08.trim(); // trimmedType
            if ($07 === 'hover') return 'mouseover';
            if ($07 === 'unmoused') return 'mouseout';
            return $07;
        });

        $06.forEach($08 => { // types, type
            this.container.addEventListener($08, listener, useCapture);
        });
    },

    removeEventListener: function (eventTypes, listener, useCapture = false) {
        if (!eventTypes || typeof listener !== 'function') {
            console.error('StatsPanel: Ungültige Argumente für removeEventListener. Erwartet: eventTypes (string), listener (function).');
            return;
        }

        const $09 = eventTypes.split('|').map($0B => { // types, type
            const $0A = $0B.trim(); // trimmedType
            if ($0A === 'hover') return 'mouseover';
            if ($0A === 'unmoused') return 'mouseout';
            return $0A;
        });

        $09.forEach($0B => { // types, type
            this.container.removeEventListener($0B, listener, useCapture);
        });
    }
};

StatsPanel.Panel = function ($0C, $0D, $0E) { // name, fg, bg
    var $0F = Infinity, $10 = 0, $11 = Math.round; // min, max, round
    var $12 = $11(window.devicePixelRatio || 1); // PR

    var $13 = 80 * $12, $14 = 48 * $12,    // WIDTH, HEIGHT
        $15 = 3 * $12, $16 = 2 * $12,      // TEXT_X, TEXT_Y
        $17 = 3 * $12, $18 = 15 * $12,     // GRAPH_X, GRAPH_Y
        $19 = 74 * $12, $1A = 30 * $12;    // GRAPH_WIDTH, GRAPH_HEIGHT

    var $1B = document.createElement('canvas'); // canvas
    $1B.width = $13;
    $1B.height = $14;
    $1B.style.cssText = 'width:80px;height:48px';

    var $1C = $1B.getContext('2d'); // context
    $1C.font = 'bold ' + (9 * $12) + 'px Helvetica,Arial,sans-serif';
    $1C.textBaseline = 'top';

    $1C.fillStyle = $0E; // bg
    $1C.fillRect(0, 0, $13, $14);
    $1C.fillStyle = $0D; // fg
    $1C.fillText($0C, $15, $16); // name, TEXT_X, TEXT_Y
    $1C.fillRect($17, $18, $19, $1A); // GRAPH_X, GRAPH_Y, GRAPH_WIDTH, GRAPH_HEIGHT
    $1C.fillStyle = $0E; // bg
    $1C.globalAlpha = 0.9;
    $1C.fillRect($17, $18, $19, $1A);

    return {
        dom: $1B, // canvas
        update: function ($1D, $1E) { // value, maxValue
            $0F = Math.min($0F, $1D); // min, value
            $10 = Math.max($10, $1D); // max, value
            
            $1C.fillStyle = $0E; // context, bg
            $1C.globalAlpha = 1;
            $1C.fillRect(0, 0, $13, $18); // WIDTH, GRAPH_Y
            $1C.fillStyle = $0D; // fg
            $1C.fillText($11($1D) + ' ' + $0C + ' (' + $11($0F) + '-' + $11($10) + ')', $15, $16);
            $1C.drawImage($1B, $17 + $12, $18, $19 - $12, $1A, $17, $18, $19 - $12, $1A);
            $1C.fillRect($17 + $19 - $12, $18, $12, $1A);
            $1C.fillStyle = $0E; // bg
            $1C.globalAlpha = 0.9;
            $1C.fillRect($17 + $19 - $12, $18, $12, $11((1 - ($1D / $1E)) * $1A)); // value/maxValue
        }
    };
};

return StatsPanel;

})));
